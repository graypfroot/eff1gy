#pragma once
#include <stddef.h>
#include <stdint.h>
#include <time.h>

// eff1gy link over the internet. a worker thread keeps asking the relay for work and hands each request to the main
// loop, which answers it the same way it answers the pc on the wifi. only the main loop ever touches a save

#define REMOTE_MAX (2 * 1024 * 1024 + 4096)
#define REMOTE_URL "https://graypfroot.github.io/eff1gy/#link="

enum { REMOTE_IDLE, REMOTE_ASKED, REMOTE_ANSWERED, REMOTE_STOP, REMOTE_DONE };

typedef struct {
	char code[9];
	char room[33];
	uint8_t key[32];
	char consoleToken[65];
	char consoleHash[65];
	char phoneHash[65];
	const char *kind;
	void (*random)(void *out, size_t size);

	volatile int state;
	uint8_t *msg;
	uint32_t msgLen;
	uint8_t *wire;
	char msgId[24];
	volatile int up;
	char note[96];
	uint64_t lastSeq;
} Remote;

// a fresh code and everything that comes from it. false if there's no memory for the buffers
int remoteSetup(Remote *r, const char *kind, void (*random)(void *, size_t));
void remoteFree(Remote *r);
// a plain download into memory. 0 when it worked, otherwise curl's error, or -1 for anything that isn't a 200
int webGet(const char *url, void *into, size_t cap, size_t *len, long timeout, volatile int *percent, volatile int *stop);
// the worker thread. returns after state is set to REMOTE_STOP, then state is REMOTE_DONE
void remoteRun(Remote *r);

// puts why the relay can't be reached in note, why is curl's error. a console that sat offline often has the wrong date,
// and then no secure connection works, so that gets said outright
void remoteTrouble(Remote *r, int why, time_t now);

// for the main loop: the request waiting in msg, split up. returns 0 if it's a fresh request it should answer
int remoteRequest(Remote *r, uint64_t *seq, char *cmd, size_t cmdMax, const uint8_t **body, uint32_t *bodyLen);
// puts the answer in msg and hands it back to the worker
void remoteAnswer(Remote *r, uint64_t seq, const char *err, const void *data, uint32_t size);
