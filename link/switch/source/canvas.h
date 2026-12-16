#pragma once
#include <stddef.h>
#include <stdint.h>

// draws link's screen into plain memory. nothing in here knows about the switch, so a pc can draw the same picture

#define SCREEN_W 1280
#define SCREEN_H 720

enum { FONT_TITLE, FONT_TEXT, FONT_BOLD, FONT_SMALL, FONT_NOTE, FONT_CODE };

// rgba, one byte each, with the alpha already multiplied in. it starts out see-through so the wave shows behind it
extern uint8_t canvas[SCREEN_W * SCREEN_H * 4];

void canvasClear(void);
// alpha is 0 to 255, radius 0 for square corners
void canvasBox(int x, int y, int w, int h, int radius, uint32_t rgb, int alpha);
void canvasFrame(int x, int y, int w, int h, int radius, uint32_t rgb, int alpha);
// an rgba picture already at the right size
void canvasImage(int x, int y, int w, int h, int radius, const uint8_t *rgba);
void canvasLogo(int x, int y);
// y is the line the letters stand on. returns where the text ended
int canvasText(int font, int x, int y, uint32_t rgb, const char *text);
int canvasTextWidth(int font, const char *text);
// like canvasText, but cuts it short with ... when it doesn't fit
void canvasTextFit(int font, int x, int y, int wide, uint32_t rgb, const char *text);

// a 256x256 rgb picture down to px*px rgba. every pixel averages the part it covers, so it stays smooth
void shrinkIcon(const uint8_t *rgb, uint8_t *rgba, int px);

// a letter nunito doesn't have, like a japanese name. grey gets up to 64x64 bytes. returns 0 if it can't be drawn
typedef struct {
	int w, h, x, y, advance;
	uint8_t grey[64 * 64];
} Letter;
int systemLetter(uint32_t code, int size, Letter *out);
