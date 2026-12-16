#include "pieces.h"
#include <string.h>
#include "auth.h"

void piecesOut(Pieces *p, uint8_t *data, uint32_t size) {
	uint8_t sum[32];
	sha256(data, size, sum);
	toHex(sum, 32, p->sum);
	p->way = PIECES_OUT;
	p->data = data;
	p->size = p->have = size;
}

const uint8_t *piecesTake(const Pieces *p, uint32_t at, uint32_t len) {
	if (p->way != PIECES_OUT || !len || at > p->size || len > p->size - at) return NULL;
	return p->data + at;
}

void piecesIn(Pieces *p, uint8_t *data, uint32_t size) {
	p->way = PIECES_IN;
	p->data = data;
	p->size = size;
	p->have = 0;
}

int piecesAdd(Pieces *p, uint32_t at, const uint8_t *from, uint32_t len) {
	if (p->way != PIECES_IN || !len || at > p->have || len > p->size - at) return -1;
	memcpy(p->data + at, from, len);
	if (at + len > p->have) p->have = at + len;
	return 0;
}

int piecesComplete(const Pieces *p, uint32_t size) {
	return p->way == PIECES_IN && size && p->size == size && p->have == size;
}

void piecesDrop(Pieces *p) {
	p->way = PIECES_NONE;
	p->size = p->have = 0;
}
