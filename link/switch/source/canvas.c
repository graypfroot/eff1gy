#include "canvas.h"
#include <math.h>
#include <string.h>

uint8_t canvas[SCREEN_W * SCREEN_H * 4];

__asm__(".section .rodata\n.balign 8\n.global linkArt\nlinkArt:\n.incbin \"" ART_FILE "\"\n.previous\n");
extern const uint8_t linkArt[];

typedef struct {
	uint32_t code;
	uint16_t w, h;
	int16_t x, y;
	uint16_t advance, pad;
	uint32_t at;
} Glyph;

static const int SIZES[] = {26, 20, 20, 17, 22, 84};

static uint32_t u32At(uint32_t at) {
	uint32_t v;
	memcpy(&v, linkArt + at, 4);
	return v;
}

static void blend(int x, int y, uint32_t rgb, int alpha) {
	if (x < 0 || y < 0 || x >= SCREEN_W || y >= SCREEN_H || alpha <= 0) return;
	uint8_t *p = canvas + (y * SCREEN_W + x) * 4;
	for (int i = 0; i < 3; i++) {
		int c = (rgb >> (16 - i * 8)) & 255;
		p[i] = (uint8_t)(p[i] + ((c - p[i]) * alpha + (c > p[i] ? 127 : -127)) / 255);
	}
	p[3] = 255;
}

void canvasFill(uint32_t rgb) {
	for (int i = 0; i < SCREEN_W * SCREEN_H; i++) {
		canvas[i * 4] = rgb >> 16, canvas[i * 4 + 1] = rgb >> 8, canvas[i * 4 + 2] = rgb, canvas[i * 4 + 3] = 255;
	}
}

// how much of a pixel sits inside a rounded box, 0 to 1. only the corners need the math
static float inside(float px, float py, float w, float h, float r) {
	float dx = px < r ? r - px : px > w - r ? px - (w - r) : 0;
	float dy = py < r ? r - py : py > h - r ? py - (h - r) : 0;
	if (dx <= 0 || dy <= 0) return px < 0 || py < 0 || px > w || py > h ? 0 : 1;
	float d = r - sqrtf(dx * dx + dy * dy) + 0.5f;
	return d < 0 ? 0 : d > 1 ? 1 : d;
}

void canvasBox(int x, int y, int w, int h, int radius, uint32_t rgb, int alpha) {
	for (int j = 0; j < h; j++)
		for (int i = 0; i < w; i++) blend(x + i, y + j, rgb, (int)(alpha * inside(i + 0.5f, j + 0.5f, w, h, radius) + 0.5f));
}

void canvasFrame(int x, int y, int w, int h, int radius, uint32_t rgb, int alpha) {
	for (int j = 0; j < h; j++)
		for (int i = 0; i < w; i++) {
			if (i > radius && i < w - radius - 1 && j > 0 && j < h - 1) continue;
			float a = inside(i + 0.5f, j + 0.5f, w, h, radius);
			float b = i < 1 || j < 1 || i >= w - 1 || j >= h - 1 ? 0 : inside(i - 0.5f, j - 0.5f, w - 2, h - 2, radius > 1 ? radius - 1 : 0);
			blend(x + i, y + j, rgb, (int)(alpha * (a - b) + 0.5f));
		}
}

void canvasImage(int x, int y, int w, int h, int radius, const uint8_t *rgba) {
	for (int j = 0; j < h; j++)
		for (int i = 0; i < w; i++) {
			const uint8_t *p = rgba + (j * w + i) * 4;
			blend(x + i, y + j, (uint32_t)p[0] << 16 | p[1] << 8 | p[2], (int)(p[3] * inside(i + 0.5f, j + 0.5f, w, h, radius) + 0.5f));
		}
}

void canvasLogo(int x, int y) {
	canvasImage(x, y, 48, 48, 11, linkArt + u32At(8));
}

static int glyphOf(int font, uint32_t code, Glyph *out) {
	uint32_t count = u32At(16 + font * 8), table = u32At(20 + font * 8);
	int lo = 0, hi = (int)count - 1;
	while (lo <= hi) {
		int mid = (lo + hi) / 2;
		memcpy(out, linkArt + table + mid * sizeof(Glyph), sizeof(Glyph));
		if (out->code == code) return 1;
		if (out->code < code) lo = mid + 1;
		else hi = mid - 1;
	}
	return 0;
}

// one letter out of utf-8. broken text turns into ? instead of stopping
static uint32_t next(const char **s) {
	const uint8_t *p = (const uint8_t *)*s;
	int n = p[0] < 0x80 ? 0 : (p[0] & 0xE0) == 0xC0 ? 1 : (p[0] & 0xF0) == 0xE0 ? 2 : (p[0] & 0xF8) == 0xF0 ? 3 : -1;
	uint32_t code = n <= 0 ? p[0] : p[0] & (0x3F >> n);
	if (n < 0) code = '?', n = 0;
	for (int i = 1; i <= n; i++) {
		if ((p[i] & 0xC0) != 0x80) {
			*s += i;
			return '?';
		}
		code = code << 6 | (p[i] & 0x3F);
	}
	*s += n + 1;
	return code;
}

// widths are kept in 64ths of a pixel so long lines don't drift
static int letter(int font, int x64, int y, uint32_t rgb, uint32_t code, int show) {
	Glyph g;
	static Letter sys;
	if (!glyphOf(font, code, &g)) {
		if (code > 127 && systemLetter(code, SIZES[font], &sys)) {
			if (show)
				for (int j = 0; j < sys.h; j++)
					for (int i = 0; i < sys.w; i++) blend((x64 + 32) / 64 + sys.x + i, y + sys.y + j, rgb, sys.grey[j * sys.w + i]);
			return sys.advance * 64;
		}
		if (!glyphOf(font, '?', &g)) return 0;
	}
	if (show) {
		const uint8_t *px = linkArt + u32At(12) + g.at;
		int row = (g.w + 1) / 2, left = (x64 + 32) / 64 + g.x;
		for (int j = 0; j < g.h; j++)
			for (int i = 0; i < g.w; i++) {
				int v = px[j * row + i / 2];
				blend(left + i, y + g.y + j, rgb, (i & 1 ? v & 15 : v >> 4) * 17);
			}
	}
	return g.advance;
}

int canvasText(int font, int x, int y, uint32_t rgb, const char *text) {
	int at = x * 64;
	while (*text) at += letter(font, at, y, rgb, next(&text), 1);
	return (at + 32) / 64;
}

int canvasTextWidth(int font, const char *text) {
	int at = 0;
	while (*text) at += letter(font, 0, 0, 0, next(&text), 0);
	return (at + 32) / 64;
}

void canvasTextFit(int font, int x, int y, int wide, uint32_t rgb, const char *text) {
	if (canvasTextWidth(font, text) <= wide) {
		canvasText(font, x, y, rgb, text);
		return;
	}
	int room = (wide - canvasTextWidth(font, "...")) * 64, at = 0;
	const char *end = text;
	while (*end) {
		const char *s = end;
		int w = letter(font, 0, 0, 0, next(&s), 0);
		if (at + w > room) break;
		at += w;
		end = s;
	}
	int px = x * 64;
	while (text < end) px += letter(font, px, y, rgb, next(&text), 1);
	canvasText(font, (px + 32) / 64, y, rgb, "...");
}

void shrinkIcon(const uint8_t *rgb, uint8_t *rgba, int px) {
	for (int y = 0; y < px; y++)
		for (int x = 0; x < px; x++) {
			int x0 = x * 256 / px, x1 = ((x + 1) * 256 + px - 1) / px, y0 = y * 256 / px, y1 = ((y + 1) * 256 + px - 1) / px, n = 0, sum[3] = {0};
			for (int j = y0; j < y1 && j < 256; j++)
				for (int i = x0; i < x1 && i < 256; i++, n++)
					for (int c = 0; c < 3; c++) sum[c] += rgb[(j * 256 + i) * 3 + c];
			for (int c = 0; c < 3; c++) rgba[(y * px + x) * 4 + c] = sum[c] / n;
			rgba[(y * px + x) * 4 + 3] = 255;
		}
}
