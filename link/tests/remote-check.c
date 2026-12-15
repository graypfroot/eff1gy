#include <stdio.h>
#include <string.h>
#include "../common/auth.h"
#include "../common/remote.h"

// the derivation and the request and answer framing, checked against what node works out for the same code.
// the network half needs a console, so curl and mbedtls are stubbed out here
#include <curl/curl.h>
#include <mbedtls/gcm.h>
CURL *curl_easy_init(void){return 0;} void curl_easy_reset(CURL*c){(void)c;} CURLcode curl_easy_setopt(CURL*c,int o,...){(void)c;(void)o;return 0;} CURLcode curl_easy_perform(CURL*c){(void)c;return 1;} CURLcode curl_easy_getinfo(CURL*c,int o,...){(void)c;(void)o;return 0;} void curl_easy_cleanup(CURL*c){(void)c;} struct curl_slist*curl_slist_append(struct curl_slist*l,const char*s){(void)s;return l;} void curl_slist_free_all(struct curl_slist*l){(void)l;} void mbedtls_gcm_init(mbedtls_gcm_context*g){(void)g;} int mbedtls_gcm_setkey(mbedtls_gcm_context*g,int a,const unsigned char*k,unsigned int b){(void)g;(void)a;(void)k;(void)b;return 0;} int mbedtls_gcm_auth_decrypt(mbedtls_gcm_context*g,size_t a,const unsigned char*b,size_t c,const unsigned char*d,size_t e,const unsigned char*f,size_t h,const unsigned char*i,unsigned char*j){(void)g;(void)a;(void)b;(void)c;(void)d;(void)e;(void)f;(void)h;(void)i;(void)j;return 1;} int mbedtls_gcm_crypt_and_tag(mbedtls_gcm_context*g,int a,size_t b,const unsigned char*c,size_t d,const unsigned char*e,size_t f,const unsigned char*h,unsigned char*i,size_t j,unsigned char*k){(void)g;(void)a;(void)b;(void)c;(void)d;(void)e;(void)f;(void)h;(void)i;(void)j;(void)k;return 0;} void mbedtls_gcm_free(mbedtls_gcm_context*g){(void)g;}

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
	if (!bad) puts("ok: derivation matches node, requests split and answers frame right, replays are refused");
	return bad != 0;
}
