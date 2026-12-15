#include "qr.h"
#include <string.h>

// written from the qr code spec. only what link needs: byte mode, level m, versions 1 to 6, so no version info blocks

static const uint8_t ECC_PER_BLOCK[7] = {0, 10, 16, 26, 18, 24, 16};
static const uint8_t BLOCKS[7] = {0, 1, 1, 1, 2, 2, 4};
static const uint8_t ALIGN[7] = {0, 0, 18, 22, 26, 30, 34};

typedef struct {
	int size;
	uint8_t dark[QR_MAX][QR_MAX];
	uint8_t fixed[QR_MAX][QR_MAX];
} Grid;

static void put(Grid *g, int x, int y, int dark) {
	g->dark[y][x] = dark;
	g->fixed[y][x] = 1;
}

static void finder(Grid *g, int cx, int cy) {
	for (int dy = -4; dy <= 4; dy++)
		for (int dx = -4; dx <= 4; dx++) {
			int x = cx + dx, y = cy + dy;
			if (x < 0 || y < 0 || x >= g->size || y >= g->size) continue;
			int d = dx < 0 ? -dx : dx, e = dy < 0 ? -dy : dy, m = d > e ? d : e;
			put(g, x, y, m != 2 && m != 4);
		}
}

static void alignment(Grid *g, int cx, int cy) {
	for (int dy = -2; dy <= 2; dy++)
		for (int dx = -2; dx <= 2; dx++) {
			int d = dx < 0 ? -dx : dx, e = dy < 0 ? -dy : dy;
			put(g, cx + dx, cy + dy, (d > e ? d : e) != 1);
		}
}

// level m is 00, then the mask number, spread out with bch(15,5) and xored so it's never all light
static void format(Grid *g, int mask) {
	int data = mask, rem = data;
	for (int i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >> 9) * 0x537);
	int bits = ((data << 10) | rem) ^ 0x5412;
	int n = g->size;
	for (int i = 0; i <= 5; i++) put(g, 8, i, (bits >> i) & 1);
	put(g, 8, 7, (bits >> 6) & 1);
	put(g, 8, 8, (bits >> 7) & 1);
	put(g, 7, 8, (bits >> 8) & 1);
	for (int i = 9; i < 15; i++) put(g, 14 - i, 8, (bits >> i) & 1);
	for (int i = 0; i < 8; i++) put(g, n - 1 - i, 8, (bits >> i) & 1);
	for (int i = 8; i < 15; i++) put(g, 8, n - 15 + i, (bits >> i) & 1);
	put(g, 8, n - 8, 1);
}

static void functions(Grid *g, int version) {
	int n = g->size;
	for (int i = 0; i < n; i++) {
		put(g, 6, i, i % 2 == 0);
		put(g, i, 6, i % 2 == 0);
	}
	finder(g, 3, 3);
	finder(g, n - 4, 3);
	finder(g, 3, n - 4);
	if (ALIGN[version]) alignment(g, ALIGN[version], ALIGN[version]);
	format(g, 0);
}

static uint8_t gfMul(uint8_t a, uint8_t b) {
	uint8_t r = 0;
	for (int i = 7; i >= 0; i--) {
		r = (uint8_t)((r << 1) ^ ((r >> 7) * 0x11D));
		if ((b >> i) & 1) r ^= a;
	}
	return r;
}

// reed solomon remainder with the generator whose roots are a^0 .. a^(degree-1)
static void eccOf(const uint8_t *data, int len, int degree, uint8_t *out) {
	uint8_t gen[32] = {0};
	gen[degree - 1] = 1;
	uint8_t root = 1;
	for (int i = 0; i < degree; i++) {
		for (int j = 0; j < degree; j++) {
			gen[j] = gfMul(gen[j], root);
			if (j + 1 < degree) gen[j] ^= gen[j + 1];
		}
		root = gfMul(root, 2);
	}
	memset(out, 0, degree);
	for (int i = 0; i < len; i++) {
		uint8_t f = data[i] ^ out[0];
		memmove(out, out + 1, degree - 1);
		out[degree - 1] = 0;
		for (int j = 0; j < degree; j++) out[j] ^= gfMul(gen[j], f);
	}
}

static int masked(int mask, int x, int y) {
	switch (mask) {
	case 0: return (x + y) % 2 == 0;
	case 1: return y % 2 == 0;
	case 2: return x % 3 == 0;
	case 3: return (x + y) % 3 == 0;
	case 4: return (x / 3 + y / 2) % 2 == 0;
	case 5: return x * y % 2 + x * y % 3 == 0;
	case 6: return (x * y % 2 + x * y % 3) % 2 == 0;
	default: return ((x + y) % 2 + x * y % 3) % 2 == 0;
	}
}

static void applyMask(Grid *g, int mask) {
	for (int y = 0; y < g->size; y++)
		for (int x = 0; x < g->size; x++)
			if (!g->fixed[y][x] && masked(mask, x, y)) g->dark[y][x] ^= 1;
}

static int at(const Grid *g, int x, int y, int col) {
	return col ? g->dark[x][y] : g->dark[y][x];
}

// the four penalty rules, so the mask picked is one scanners read easily
static long penalty(const Grid *g) {
	int n = g->size;
	long p = 0;
	for (int col = 0; col < 2; col++)
		for (int y = 0; y < n; y++) {
			int run = 1;
			for (int x = 1; x <= n; x++) {
				if (x < n && at(g, x, y, col) == at(g, x - 1, y, col)) {
					run++;
					continue;
				}
				if (run >= 5) p += run - 2;
				run = 1;
			}
			for (int x = 0; x + 11 <= n; x++) {
				static const uint8_t A[11] = {1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0}, B[11] = {0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1};
				int a = 1, b = 1;
				for (int k = 0; k < 11; k++) {
					a &= at(g, x + k, y, col) == A[k];
					b &= at(g, x + k, y, col) == B[k];
				}
				p += 40 * (a + b);
			}
		}
	int dark = 0;
	for (int y = 0; y < n; y++)
		for (int x = 0; x < n; x++) {
			dark += g->dark[y][x];
			if (x + 1 < n && y + 1 < n && g->dark[y][x] == g->dark[y][x + 1] && g->dark[y][x] == g->dark[y + 1][x] && g->dark[y][x] == g->dark[y + 1][x + 1]) p += 3;
		}
	int pct = dark * 100 / (n * n);
	p += 10 * ((pct > 50 ? pct - 50 : 50 - pct) / 5);
	return p;
}

int qrMake(const char *text, uint8_t modules[QR_MAX * QR_MAX]) {
	int len = (int)strlen(text);
	for (int version = 1; version <= 6; version++) {
		static Grid g;
		memset(&g, 0, sizeof(g));
		g.size = 17 + 4 * version;
		functions(&g, version);
		int raw = 0;
		for (int y = 0; y < g.size; y++)
			for (int x = 0; x < g.size; x++) raw += !g.fixed[y][x];
		int total = raw / 8, blocks = BLOCKS[version], ecc = ECC_PER_BLOCK[version];
		int capacity = total - blocks * ecc;
		if (4 + 8 + 8 * len > capacity * 8) continue;

		uint8_t data[160] = {0};
		int bit = 0;
#define PUSH(v, nbits) for (int i_ = (nbits) - 1; i_ >= 0; i_--, bit++) data[bit >> 3] |= (uint8_t)((((v) >> i_) & 1) << (7 - (bit & 7)))
		PUSH(4, 4);
		PUSH(len, 8);
		for (int i = 0; i < len; i++) PUSH((uint8_t)text[i], 8);
		int end = capacity * 8;
		for (int i = 0; i < 4 && bit < end; i++) bit++;
		bit = (bit + 7) & ~7;
		for (int pad = 0xEC; bit < end; pad ^= 0xEC ^ 0x11) PUSH(pad, 8);
#undef PUSH

		// split into blocks, short ones first, each gets its own error correction, then everything is interleaved
		uint8_t all[200], eccs[4][32];
		int shortLen = total / blocks - ecc, longCount = total % blocks, off = 0, k = 0;
		int starts[4], lens[4];
		for (int b = 0; b < blocks; b++) {
			lens[b] = shortLen + (b >= blocks - longCount);
			starts[b] = off;
			eccOf(data + off, lens[b], ecc, eccs[b]);
			off += lens[b];
		}
		for (int i = 0; i <= shortLen; i++)
			for (int b = 0; b < blocks; b++)
				if (i < lens[b]) all[k++] = data[starts[b] + i];
		for (int i = 0; i < ecc; i++)
			for (int b = 0; b < blocks; b++) all[k++] = eccs[b][i];

		int i = 0;
		for (int right = g.size - 1; right >= 1; right -= 2) {
			if (right == 6) right = 5;
			for (int v = 0; v < g.size; v++)
				for (int j = 0; j < 2; j++) {
					int x = right - j, up = ((right + 1) & 2) == 0, y = up ? g.size - 1 - v : v;
					if (g.fixed[y][x]) continue;
					if (i < k * 8) g.dark[y][x] = (all[i >> 3] >> (7 - (i & 7))) & 1;
					i++;
				}
		}

		int best = 0;
		long bestScore = -1;
		for (int mask = 0; mask < 8; mask++) {
			applyMask(&g, mask);
			format(&g, mask);
			long s = penalty(&g);
			if (bestScore < 0 || s < bestScore) {
				bestScore = s;
				best = mask;
			}
			applyMask(&g, mask);
		}
		applyMask(&g, best);
		format(&g, best);
		for (int y = 0; y < g.size; y++)
			for (int x = 0; x < g.size; x++) modules[y * g.size + x] = g.dark[y][x];
		return g.size;
	}
	return 0;
}
