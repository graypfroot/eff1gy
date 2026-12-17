#pragma once
#include <stddef.h>
#include <stdint.h>

// the website keeps the newest link next to a one line note about it: version, size, sha256
#define UPDATE_URL "https://graypfroot.github.io/eff1gy/link/"
#define UPDATE_MAX (16 * 1024 * 1024)

typedef struct {
	char version[16];
	uint32_t size;
	char sum[65];
} Update;

// 1 if the note makes sense and is about something newer than mine
int updateRead(const char *note, size_t len, const char *mine, Update *out);
// these two wait on the network, so they belong on their own thread. stop cuts them short
int updateLook(const char *kind, const char *mine, Update *out, volatile int *stop);
// 0 if the file that arrived is exactly the one the note described, otherwise curl's error or -1
int updateFetch(const char *ext, const Update *u, uint8_t *into, volatile int *percent, volatile int *stop);
