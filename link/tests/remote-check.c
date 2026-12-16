#include <stdio.h>
#include <string.h>
#include "../common/auth.h"
#include "../common/remote.h"

// the derivation and the request and answer framing, checked against what node works out for the same code.
// the network half needs a console, so curl and mbedtls are stubbed out here

static void fixed(void *out, size_t size) {
	// these pick 7K2M9QXH from the alphabet
	static const unsigned char b[8] = {7, 19, 2, 20, 9, 23, 29, 17};
	memcpy(out, b, size < 8 ? size : 8);
}

static int same(const char *what, const char *got, const char *want) {
	if (strcmp(got, want)) return printf("%s: got %s want %s\n", what, got, want), 1;
	return 0;
}

int main(void) {
	Remote r;
	if (!remoteSetup(&r, "3DS", fixed)) return puts("no memory"), 1;
	char key[65];
	toHex(r.key, 32, key);
	int bad = same("code", r.code, "7K2M9QXH") + same("room", r.room, "6dcfd71632df34d0a77a8b161566afaf") +
		same("key", key, "bc690e8d60b78bee85a0762905b39fe8e231f9155373f3f310c58d8689a297d0") +
		same("console token", r.consoleToken, "34d50ea5686a84dd30673a3b3704d406a9330964af56206121a25e730b4f6ba7") +
		same("console hash", r.consoleHash, "39dcf6ece70d96d240590839a8294b8c142d9a59632b2830d3f538c922f58ac4") +
		same("phone hash", r.phoneHash, "4528d4f0a07c28f0d4f9d3c675c2eab7f2eb9ba2a0b0bf69a8fcf19065e55a43");

	const char put[] = "1765900000000123 PUT 0004000000055D00 1 5 abc\nhello";
	memcpy(r.msg, put, sizeof(put) - 1);
	r.msgLen = sizeof(put) - 1;
	unsigned long long seq;
	char cmd[200];
	const unsigned char *body;
	unsigned int len;
	if (remoteRequest(&r, (uint64_t *)&seq, cmd, sizeof(cmd), &body, (uint32_t *)&len) || seq != 1765900000000123ULL || strcmp(cmd, "PUT 0004000000055D00 1 5 abc") || len != 5 || memcmp(body, "hello", 5))
		bad += puts("a put didn't split right");
	remoteAnswer(&r, seq, NULL, "data!", 5);
	if (r.msgLen != 27 || memcmp(r.msg, "1765900000000123 OK 5\ndata!", 27)) bad += printf("answer was %.*s\n", (int)r.msgLen, r.msg);
	// the same request again is turned away, and that answer goes back on its own
	memcpy(r.msg, put, sizeof(put) - 1);
	r.msgLen = sizeof(put) - 1;
	if (!remoteRequest(&r, (uint64_t *)&seq, cmd, sizeof(cmd), &body, (uint32_t *)&len)) bad += puts("a replayed request got through");
	if (!strstr((char *)r.msg, "ERR that request was already used") || r.state != REMOTE_ANSWERED) bad += puts("the replay wasn't answered");
	remoteAnswer(&r, 7, "can't read that save", NULL, 0);
	if (r.msgLen != strlen("7 ERR can't read that save\n")) bad += puts("error answer is off");
	remoteTrouble(&r, 60, 1546300800);
	bad += same("old clock", r.note, "This 3DS thinks it's 2019-01-01. Set the right date in its settings.");
	remoteTrouble(&r, 60, 1893456000);
	bad += same("clock ahead", r.note, "No secure connection (60). Is it really 2030-01-01? If not, fix the date.");
	remoteTrouble(&r, 6, 1797454800);
	bad += same("no dns", r.note, "Can't find the relay (6). Is this 3DS on the internet?");
	remoteTrouble(&r, 28, 1797454800);
	bad += same("timeout", r.note, "Can't reach the relay (28). Trying again...");
	if (!bad) puts("ok: derivation matches node, requests split and answers frame right, replays are refused");
	return bad != 0;
}
