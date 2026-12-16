#include <switch.h>
#include <setjmp.h>
#include <stdio.h>
#include <string.h>
#include <ft2build.h>
#include FT_FREETYPE_H
#include <jpeglib.h>
#include "canvas.h"
#include "system.h"

// the parts of the screen that need the switch itself: its own fonts for letters nunito doesn't have, and game icons

static FT_Library lib;
static FT_Face faces[PlSharedFontType_Total];
static int opened;

static void openFonts(void) {
	opened = 1;
	if (R_FAILED(plInitialize(PlServiceType_User))) return;
	if (FT_Init_FreeType(&lib)) return;
	for (int i = 0; i < PlSharedFontType_Total; i++) {
		PlFontData d;
		if (R_FAILED(plGetSharedFontByType(&d, i)) || FT_New_Memory_Face(lib, d.address, d.size, 0, &faces[i])) faces[i] = NULL;
	}
}

int systemLetter(uint32_t code, int size, Letter *out) {
	if (!opened) openFonts();
	for (int i = 0; i < PlSharedFontType_Total; i++) {
		if (!faces[i]) continue;
		FT_UInt g = FT_Get_Char_Index(faces[i], code);
		if (!g || FT_Set_Pixel_Sizes(faces[i], 0, size) || FT_Load_Glyph(faces[i], g, FT_LOAD_RENDER)) continue;
		FT_GlyphSlot s = faces[i]->glyph;
		if (s->bitmap.width > 64 || s->bitmap.rows > 64) continue;
		out->w = s->bitmap.width, out->h = s->bitmap.rows, out->x = s->bitmap_left, out->y = -s->bitmap_top, out->advance = s->advance.x >> 6;
		for (int y = 0; y < out->h; y++) memcpy(out->grey + y * out->w, s->bitmap.buffer + y * s->bitmap.pitch, out->w);
		return 1;
	}
	return 0;
}

typedef struct {
	struct jpeg_error_mgr base;
	jmp_buf out;
} Trap;

static void onBad(j_common_ptr c) {
	longjmp(((Trap *)c->err)->out, 1);
}

static void onNote(j_common_ptr c) {
	(void)c;
}

int decodeIcon(const uint8_t *jpg, size_t size, uint8_t *rgba, int px) {
	struct jpeg_decompress_struct c;
	Trap trap;
	static uint8_t rgb[256 * 256 * 3];
	c.err = jpeg_std_error(&trap.base);
	trap.base.error_exit = onBad;
	trap.base.output_message = onNote;
	if (setjmp(trap.out)) {
		jpeg_destroy_decompress(&c);
		return 0;
	}
	jpeg_create_decompress(&c);
	jpeg_mem_src(&c, (unsigned char *)jpg, size);
	jpeg_read_header(&c, TRUE);
	c.out_color_space = JCS_RGB;
	if (c.image_width != 256 || c.image_height != 256) longjmp(trap.out, 1);
	jpeg_start_decompress(&c);
	while (c.output_scanline < 256) {
		JSAMPROW row = rgb + c.output_scanline * 256 * 3;
		jpeg_read_scanlines(&c, &row, 1);
	}
	jpeg_finish_decompress(&c);
	jpeg_destroy_decompress(&c);
	shrinkIcon(rgb, rgba, px);
	return 1;
}

void systemExit(void) {
	if (!opened) return;
	for (int i = 0; i < PlSharedFontType_Total; i++)
		if (faces[i]) FT_Done_Face(faces[i]);
	if (lib) FT_Done_FreeType(lib);
	plExit();
}
