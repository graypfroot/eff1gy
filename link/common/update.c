#include "update.h"
#include "auth.h"
#include "remote.h"
#include <stdio.h>
#include <string.h>

static int parts(const char *v, unsigned out[3]) {
	char extra;
	return !v[strspn(v, "0123456789.")] && sscanf(v, "%5u.%5u.%5u%c", &out[0], &out[1], &out[2], &extra) == 3;
}

int updateRead(const char *note, size_t len, const char *mine, Update *out) {
	char line[128];
	unsigned a[3], b[3], size;
	if (len >= sizeof(line)) return 0;
	memcpy(line, note, len);
	line[len] = 0;
	memset(out, 0, sizeof(*out));
	if (sscanf(line, "%15s %9u %64s", out->version, &size, out->sum) != 3) return 0;
	out->size = size;
	if (strspn(out->sum, "0123456789abcdef") != 64 || out->size < 1024 || out->size > UPDATE_MAX) return 0;
	if (!parts(out->version, a) || !parts(mine, b)) return 0;
	for (int i = 0; i < 3; i++)
		if (a[i] != b[i]) return a[i] > b[i];
	return 0;
}

int updateLook(const char *kind, const char *mine, Update *out, volatile int *stop) {
	char url[128], note[128];
	size_t len = 0;
	snprintf(url, sizeof(url), UPDATE_URL "%s.txt", kind);
	if (webGet(url, note, sizeof(note) - 1, &len, 20, NULL, stop)) return 0;
	return updateRead(note, len, mine, out);
}

int updateFetch(const char *ext, const Update *u, uint8_t *into, volatile int *percent, volatile int *stop) {
	char url[128], hex[65];
	uint8_t sum[32];
	size_t len = 0;
	snprintf(url, sizeof(url), UPDATE_URL "Eff1gy-Link-%s.%s", u->version, ext);
	int why = webGet(url, into, u->size, &len, 600, percent, stop);
	if (why) return why;
	sha256(into, len, sum);
	toHex(sum, 32, hex);
	return len == u->size && sameHex(hex, u->sum, 64) ? 0 : -1;
}
