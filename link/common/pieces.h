#pragma once
#include <stdint.h>

// switch saves can be bigger than one message over the internet, so they go in pieces. going out, the whole save gets
// read once and handed over bit by bit. coming in, it's all collected first and nothing is written until it's complete

enum { PIECES_NONE, PIECES_OUT, PIECES_IN };

typedef struct {
	int way;
	uint8_t *data;
	uint32_t size, have;
	char sum[65];
} Pieces;

// data already holds size bytes to hand out
void piecesOut(Pieces *p, uint8_t *data, uint32_t size);
// a part of it, or NULL if it isn't all there
const uint8_t *piecesTake(const Pieces *p, uint32_t at, uint32_t len);
// data has room for size bytes that are about to come in
void piecesIn(Pieces *p, uint8_t *data, uint32_t size);
// 0 when it fit. the same piece twice is fine, a gap isn't
int piecesAdd(Pieces *p, uint32_t at, const uint8_t *from, uint32_t len);
int piecesComplete(const Pieces *p, uint32_t size);
void piecesDrop(Pieces *p);
