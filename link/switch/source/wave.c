#pragma GCC optimize("O3")
#include "wave.h"
#include <math.h>
#include <string.h>
#include "canvas.h"

#define W (SCREEN_W / 2)
#define H (SCREEN_H / 2)
#define STRANDS 72
#define SPARKS 46
#define TAU 6.28318530718

static const int BACK[3] = {18, 18, 21};
static const int TINT[3] = {150, 112, 48};
// hides the steps between dark shades, they're easy to see on a big tv
static const uint8_t DITHER[8][8] = {
	{0, 128, 32, 160, 8, 136, 40, 168}, {192, 64, 224, 96, 200, 72, 232, 104}, {48, 176, 16, 144, 56, 184, 24, 152}, {240, 112, 208, 80, 248, 120, 216, 88},
	{12, 140, 44, 172, 4, 132, 36, 164}, {204, 76, 236, 108, 196, 68, 228, 100}, {60, 188, 28, 156, 52, 180, 20, 148}, {252, 124, 220, 92, 244, 116, 212, 84},
};

// how bright each spot is, at half size with a spare row and column for smoothing
static uint16_t light[H + 1][W + 1];

// the ribbon is a sheet of threads seen from the side. where it folds over itself the threads bunch up and it gets brighter
static const struct {
	float tall, wide, slow, twist;
} BENDS[3] = {{40, 0.0078f, 0.21f, 2.3f}, {20, 0.0149f, -0.16f, 4.4f}, {8, 0.0262f, 0.27f, -6.1f}};

static void ribbon(double t) {
	static float add[H + 2], sinV[3][STRANDS], cosV[3][STRANDS], weight[STRANDS], y[STRANDS];
	float phase[3], flow = (float)fmod(t * 0.13, TAU);
	for (int b = 0; b < 3; b++) {
		phase[b] = (float)fmod(t * BENDS[b].slow, TAU);
		for (int v = 0; v < STRANDS; v++) {
			float a = BENDS[b].twist * v / (STRANDS - 1);
			sinV[b][v] = sinf(a), cosV[b][v] = cosf(a);
		}
	}
	for (int v = 0; v < STRANDS; v++) weight[v] = sinf(3.14159f * (v + 0.5f) / STRANDS) * 3300.0f / STRANDS;

	for (int x = 0; x < W; x++) {
		float s[3], c[3], spread = 84 + 46 * sinf(0.0057f * x - flow), mid = H * 0.53f - spread / 2 + 12 * sinf(0.0041f * x + flow);
		for (int b = 0; b < 3; b++) {
			float a = BENDS[b].wide * x + phase[b];
			s[b] = BENDS[b].tall * sinf(a), c[b] = BENDS[b].tall * cosf(a);
		}
		for (int v = 0; v < STRANDS; v++)
			y[v] = mid + spread * v / (STRANDS - 1) + s[0] * cosV[0][v] + c[0] * sinV[0][v] + s[1] * cosV[1][v] + c[1] * sinV[1][v] + s[2] * cosV[2][v] + c[2] * sinV[2][v];

		int first = H, last = 0;
		for (int v = 0; v + 1 < STRANDS; v++) {
			float a = y[v] < y[v + 1] ? y[v] : y[v + 1], b = y[v] < y[v + 1] ? y[v + 1] : y[v], thin = 1.5f - (b - a);
			if (thin > 0) a -= thin / 2, b += thin / 2;
			if (a < 0) a = 0;
			if (b > H - 1) b = H - 1;
			if (b <= a) continue;
			float much = weight[v] / (b - a);
			int ia = (int)a, ib = (int)b;
			float fa = a - ia, fb = b - ib;
			add[ia] += much * (1 - fa), add[ia + 1] += much * fa;
			add[ib] -= much * (1 - fb), add[ib + 1] -= much * fb;
			if (ia < first) first = ia;
			if (ib + 1 > last) last = ib + 1;
		}
		float sum = 0, side = x < 60 ? 0.55f + 0.45f * x / 60 : x > W - 60 ? 0.55f + 0.45f * (W - x) / 60 : 1;
		for (int j = first; j <= last && j < H; j++) {
			sum += add[j];
			add[j] = 0;
			float l = sum > 0 ? sum * side : 0;
			light[j][x] = (uint16_t)(l * 130.0f / (130.0f + l) * 64);
		}
		add[H] = add[H + 1] = 0;
	}
}

static float luck(int i, int n) {
	float f = sinf(i * 127.1f + n * 311.7f) * 43758.547f;
	return f - floorf(f);
}

// a few specks that drift along with the ribbon and fade in and out
static void sparks(double t, uint8_t *out, size_t stride, const uint8_t *layer) {
	for (int i = 0; i < SPARKS; i++) {
		float speed = 5 + 13 * luck(i, 1), life = (float)fmod(t * (0.05 + 0.07 * luck(i, 2)) + luck(i, 3), 1.0);
		float glow = sinf(3.14159f * life) * (0.65f + 0.35f * sinf((float)fmod(t * (1.1 + luck(i, 4)), TAU)));
		float x = (float)fmod(luck(i, 5) * SCREEN_W + t * speed, SCREEN_W);
		float y = SCREEN_H * 0.56f + (luck(i, 6) - 0.5f) * 330 + 24 * sinf(0.008f * x + (float)fmod(t * 0.21, TAU)) + 10 * sinf((float)fmod(t * 0.3, TAU) + i);
		float size = 1.1f + 1.1f * luck(i, 7);
		for (int j = (int)y - 3; j <= (int)y + 4; j++)
			for (int k = (int)x - 3; k <= (int)x + 4; k++) {
				if (j < 0 || k < 0 || j >= SCREEN_H || k >= SCREEN_W) continue;
				float dx = k + 0.5f - x, dy = j + 0.5f - y, a = glow * 0.9f * expf(-(dx * dx + dy * dy) / (size * size));
				int through = 255 - layer[(j * SCREEN_W + k) * 4 + 3];
				if (a < 0.01f || !through) continue;
				uint8_t *p = out + j * stride + k * 4;
				int much = (int)(a * through);
				p[0] += (255 - p[0]) * much / 255, p[1] += (238 - p[1] > 0 ? 238 - p[1] : 0) * much / 255, p[2] += (190 - p[2] > 0 ? 190 - p[2] : 0) * much / 255;
			}
	}
}

void waveFrame(double t, const uint8_t *layer, uint8_t *out, size_t stride) {
	static uint16_t row[SCREEN_W + 2];
	memset(light, 0, sizeof(light));
	ribbon(t);
	for (int y = 0; y < H; y++) light[y][W] = light[y][W - 1];
	memcpy(light[H], light[H - 1], sizeof(light[0]));
	for (int y = 0; y < SCREEN_H; y++) {
		const uint16_t *restrict a = light[y / 2], *restrict b = light[y / 2 + (y & 1)];
		for (int x = 0; x < W; x++) {
			row[x * 2] = (a[x] + b[x]) >> 1;
			row[x * 2 + 1] = (a[x] + b[x] + a[x + 1] + b[x + 1]) >> 2;
		}
		const uint8_t *restrict l = layer + y * SCREEN_W * 4;
		uint8_t *restrict o = out + y * stride;
		uint8_t dots[16];
		for (int x = 0; x < 16; x++) dots[x] = DITHER[y & 7][x & 7];
		for (int x = 0; x < SCREEN_W; x++) {
			uint32_t lit = row[x], spot = dots[x & 15], through = 255 - l[x * 4 + 3];
			uint32_t r = BACK[0] + ((lit * TINT[0] + spot * 64) >> 14), g = BACK[1] + ((lit * TINT[1] + spot * 64) >> 14), c = BACK[2] + ((lit * TINT[2] + spot * 64) >> 14);
			o[x * 4] = l[x * 4] + (r * through + 127) / 255;
			o[x * 4 + 1] = l[x * 4 + 1] + (g * through + 127) / 255;
			o[x * 4 + 2] = l[x * 4 + 2] + (c * through + 127) / 255;
			o[x * 4 + 3] = 255;
		}
	}
	sparks(t, out, stride, layer);
}
