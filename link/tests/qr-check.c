#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "../common/qr.h"

// reads a code back the way a scanner would (format bits, unmask, de-interleave), checks the error correction with the
// syndromes instead of the encoder's own math, and writes an svg to scan with a phone. run: qr-check "text" out.svg

static unsigned char mul(unsigned char a, unsigned char b) {
	unsigned char r = 0;
	for (int i = 7; i >= 0; i--) {
		r = (unsigned char)((r << 1) ^ ((r >> 7) * 0x11D));
		if ((b >> i) & 1) r ^= a;
	}
	return r;
}

static int fmtAt(const unsigned char *m, int n) {
	int bits = 0;
	for (int i = 0; i <= 5; i++) bits |= m[i * n + 8] << i;
	bits |= m[7 * n + 8] << 6;
	bits |= m[8 * n + 8] << 7;
	bits |= m[8 * n + 7] << 8;
	for (int i = 9; i < 15; i++) bits |= m[8 * n + 14 - i] << i;
	return bits;
}

int main(int argc, char **argv) {
	const char *text = argc > 1 ? argv[1] : "https://graypfroot.github.io/eff1gy/#link=K7MX2QPH";
	unsigned char m[QR_MAX * QR_MAX];
	int n = qrMake(text, m);
	if (!n) return puts("didn't fit"), 1;
	int version = (n - 17) / 4;

	// the second copy of the format bits has to match the first
	int bits = fmtAt(m, n), second = 0;
	for (int i = 0; i < 8; i++) second |= m[8 * n + n - 1 - i] << i;
	for (int i = 8; i < 15; i++) second |= m[(n - 15 + i) * n + 8] << i;
	if (bits != second) return printf("format copies differ %x %x\n", bits, second), 1;
	int mask = -1;
	for (int t = 0; t < 8; t++) {
		int rem = t;
		for (int i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >> 9) * 0x537);
		if ((((t << 10) | rem) ^ 0x5412) == bits) mask = t;
	}
	if (mask < 0) return puts("format bits aren't a valid level m code"), 1;
	if (!m[(n - 8) * n + 8]) return puts("dark module missing"), 1;

	// which modules are data: everything but finders, separators, timing, alignment, format
	static unsigned char fn[QR_MAX][QR_MAX];
	memset(fn, 0, sizeof(fn));
	for (int y = 0; y < n; y++)
		for (int x = 0; x < n; x++) {
			if ((x < 9 && y < 9) || (x >= n - 8 && y < 9) || (x < 9 && y >= n - 8) || x == 6 || y == 6) fn[y][x] = 1;
		}
	const int align[7] = {0, 0, 18, 22, 26, 30, 34};
	if (align[version])
		for (int y = align[version] - 2; y <= align[version] + 2; y++)
			for (int x = align[version] - 2; x <= align[version] + 2; x++) fn[y][x] = 1;

	unsigned char raw[200] = {0};
	int i = 0;
	for (int right = n - 1; right >= 1; right -= 2) {
		if (right == 6) right = 5;
		for (int v = 0; v < n; v++)
			for (int j = 0; j < 2; j++) {
				int x = right - j, up = ((right + 1) & 2) == 0, y = up ? n - 1 - v : v;
				if (fn[y][x]) continue;
				int masks[8] = {(x + y) % 2 == 0, y % 2 == 0, x % 3 == 0, (x + y) % 3 == 0, (x / 3 + y / 2) % 2 == 0, x * y % 2 + x * y % 3 == 0, (x * y % 2 + x * y % 3) % 2 == 0, ((x + y) % 2 + x * y % 3) % 2 == 0};
				int b = m[y * n + x] ^ masks[mask];
				if (i / 8 < 200) raw[i / 8] |= (unsigned char)(b << (7 - i % 8));
				i++;
			}
	}
	const int eccPer[7] = {0, 10, 16, 26, 18, 24, 16}, blocks[7] = {0, 1, 1, 1, 2, 2, 4};
	int total = i / 8, nb = blocks[version], ecc = eccPer[version];
	int shortLen = total / nb - ecc, longs = total % nb;
	unsigned char block[4][80];
	int len[4], k = 0;
	for (int b = 0; b < nb; b++) len[b] = shortLen + (b >= nb - longs);
	for (int x = 0; x <= shortLen; x++)
		for (int b = 0; b < nb; b++)
			if (x < len[b]) block[b][x] = raw[k++];
	for (int x = 0; x < ecc; x++)
		for (int b = 0; b < nb; b++) block[b][len[b] + x] = raw[k++];

	// a real codeword is zero at a^0 .. a^(ecc-1)
	for (int b = 0; b < nb; b++) {
		unsigned char a = 1;
		for (int j = 0; j < ecc; j++) {
			unsigned char s = 0;
			for (int x = 0; x < len[b] + ecc; x++) s = mul(s, a) ^ block[b][x];
			if (s) return printf("block %d syndrome %d is %d\n", b, j, s), 1;
			a = mul(a, 2);
		}
	}
	unsigned char data[200];
	int d = 0;
	for (int b = 0; b < nb; b++)
		for (int x = 0; x < len[b]; x++) data[d++] = block[b][x];
	if ((data[0] >> 4) != 4) return puts("not byte mode"), 1;
	int count = ((data[0] & 15) << 4) | (data[1] >> 4);
	char back[200];
	for (int c = 0; c < count; c++) back[c] = (char)(((data[1 + c] & 15) << 4) | (data[2 + c] >> 4));
	back[count] = 0;
	if (strcmp(back, text)) return printf("read back \"%s\"\n", back), 1;
	printf("ok: version %d, mask %d, %d codewords, reads back \"%s\"\n", version, mask, total, back);

	if (argc > 2) {
		FILE *f = fopen(argv[2], "w");
		int q = 4, s = n + 2 * q;
		fprintf(f, "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 %d %d\" width=\"%d\" height=\"%d\" shape-rendering=\"crispEdges\"><rect width=\"%d\" height=\"%d\" fill=\"#fff\"/>", s, s, s * 10, s * 10, s, s);
		for (int y = 0; y < n; y++)
			for (int x = 0; x < n; x++)
				if (m[y * n + x]) fprintf(f, "<rect x=\"%d\" y=\"%d\" width=\"1\" height=\"1\"/>", x + q, y + q);
		fputs("</svg>\n", f);
		fclose(f);
	}
	return 0;
}
