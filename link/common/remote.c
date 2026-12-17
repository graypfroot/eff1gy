#include "remote.h"
#include <curl/curl.h>
#include <mbedtls/gcm.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>
#include <sys/stat.h>
#include "auth.h"
#include "roots.h"
#ifdef __3DS__
#include <3ds.h>
#else
#include <switch.h>
#endif

#define RELAY "https://arca.hourofjoy.wiki"
#define WIRE_MAX (REMOTE_MAX + 28)
#define ROOTS_FILE "sdmc:/eff1gy/link-roots.pem"

static const char ALPHABET[] = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

static void nap(int ms) {
	svcSleepThread((long long)ms * 1000000LL);
}

static int stateIs(Remote *r, int s) {
	return __atomic_load_n(&r->state, __ATOMIC_SEQ_CST) == s;
}

static void setState(Remote *r, int s) {
	__atomic_store_n(&r->state, s, __ATOMIC_SEQ_CST);
}

static void label(const char *code, const char *what, uint8_t out[32]) {
	hmacSha256(code, strlen(code), what, strlen(what), out);
}

int remoteSetup(Remote *r, const char *kind, void (*random)(void *, size_t)) {
	memset(r, 0, sizeof(*r));
	r->kind = kind;
	r->random = random;
	r->msg = malloc(REMOTE_MAX);
	r->wire = malloc(WIRE_MAX);
	if (!r->msg || !r->wire) {
		remoteFree(r);
		return 0;
	}
	uint8_t seed[8], mac[32], sum[32];
	random(seed, sizeof(seed));
	for (int i = 0; i < 8; i++) r->code[i] = ALPHABET[seed[i] & 31];
	r->code[8] = 0;

	char hex[65];
	label(r->code, "eff1gy link room", mac);
	toHex(mac, 16, r->room);
	label(r->code, "eff1gy link key", r->key);
	label(r->code, "eff1gy link console", mac);
	toHex(mac, 32, r->consoleToken);
	sha256(r->consoleToken, 64, sum);
	toHex(sum, 32, r->consoleHash);
	label(r->code, "eff1gy link phone", mac);
	toHex(mac, 32, hex);
	sha256(hex, 64, sum);
	toHex(sum, 32, r->phoneHash);
	snprintf(r->note, sizeof(r->note), "Reaching the relay...");
	return 1;
}

void remoteFree(Remote *r) {
	free(r->msg);
	free(r->wire);
	r->msg = NULL;
	r->wire = NULL;
}

typedef struct {
	uint8_t *dst;
	size_t cap, len;
	int over;
	char id[24];
	int why;
} Got;

#if LIBCURL_VERSION_NUM < 0x074d00
// the switch's curl uses the system's own ssl. if that won't take our certificate file, its built in list has the
// same root, so it gets one more go with that. the certificate is checked either way
static int builtIn;
#endif

static size_t onBody(char *p, size_t s, size_t n, void *u) {
	Got *g = u;
	size_t k = s * n;
	if (g->len + k > g->cap) {
		g->over = 1;
		return 0;
	}
	memcpy(g->dst + g->len, p, k);
	g->len += k;
	return k;
}

static size_t onHeader(char *p, size_t s, size_t n, void *u) {
	Got *g = u;
	size_t k = s * n;
	if (k > 10 && !strncasecmp(p, "x-link-id:", 10)) {
		size_t j = 0;
		for (size_t i = 10; i < k && j < sizeof(g->id) - 1; i++)
			if (p[i] >= '0' && p[i] <= '9') g->id[j++] = p[i];
		g->id[j] = 0;
	}
	return k;
}

// turning internet mode off cuts a long wait short instead of hanging the console until it ends
static int onProgress(void *u, curl_off_t a, curl_off_t b, curl_off_t c, curl_off_t d) {
	(void)a, (void)b, (void)c, (void)d;
	return u && stateIs(u, REMOTE_STOP);
}

static void setup(CURL *c, const char *url, long timeout, Got *got) {
	curl_easy_reset(c);
	curl_easy_setopt(c, CURLOPT_URL, url);
#if LIBCURL_VERSION_NUM >= 0x074d00
	struct curl_blob roots = {(void *)LINK_ROOTS, sizeof(LINK_ROOTS) - 1, CURL_BLOB_NOCOPY};
	curl_easy_setopt(c, CURLOPT_CAINFO_BLOB, &roots);
#else
	// older curl only reads certificates from a file, so they go next to link's other files
	static int written;
	if (!written && !builtIn) {
		mkdir("sdmc:/eff1gy", 0777);
		FILE *f = fopen(ROOTS_FILE, "w");
		if (f) {
			fputs(LINK_ROOTS, f);
			fclose(f);
			written = 1;
		} else builtIn = 1;
	}
	if (!builtIn) curl_easy_setopt(c, CURLOPT_CAINFO, ROOTS_FILE);
#endif
	curl_easy_setopt(c, CURLOPT_USERAGENT, "Eff1gy-Link");
	curl_easy_setopt(c, CURLOPT_NOSIGNAL, 1L);
	curl_easy_setopt(c, CURLOPT_CONNECTTIMEOUT, 15L);
	curl_easy_setopt(c, CURLOPT_TIMEOUT, timeout);
	curl_easy_setopt(c, CURLOPT_WRITEFUNCTION, onBody);
	curl_easy_setopt(c, CURLOPT_WRITEDATA, got);
	curl_easy_setopt(c, CURLOPT_NOPROGRESS, 0L);
}

// one call to the relay. returns the http status, or 0 when it couldn't be reached at all
static long request(CURL *c, Remote *stopper, const char *method, const char *path, const char *token, const void *body, size_t bodyLen, long timeout, Got *got) {
	char url[160], auth[96];
	struct curl_slist *head = NULL;
	snprintf(url, sizeof(url), RELAY "%s", path);
	setup(c, url, timeout, got);
	curl_easy_setopt(c, CURLOPT_HEADERFUNCTION, onHeader);
	curl_easy_setopt(c, CURLOPT_HEADERDATA, got);
	curl_easy_setopt(c, CURLOPT_XFERINFOFUNCTION, onProgress);
	curl_easy_setopt(c, CURLOPT_XFERINFODATA, stopper);
	if (token) {
		snprintf(auth, sizeof(auth), "Authorization: Bearer %s", token);
		head = curl_slist_append(head, auth);
	}
	if (!strcmp(method, "POST")) {
		head = curl_slist_append(head, body && bodyLen && ((const char *)body)[0] == '{' ? "Content-Type: application/json" : "Content-Type: application/octet-stream");
		curl_easy_setopt(c, CURLOPT_POST, 1L);
		curl_easy_setopt(c, CURLOPT_POSTFIELDS, body ? body : "");
		curl_easy_setopt(c, CURLOPT_POSTFIELDSIZE_LARGE, (curl_off_t)bodyLen);
	} else if (!strcmp(method, "DELETE")) {
		curl_easy_setopt(c, CURLOPT_CUSTOMREQUEST, "DELETE");
	} else {
		curl_easy_setopt(c, CURLOPT_HTTPGET, 1L);
	}
	if (head) curl_easy_setopt(c, CURLOPT_HTTPHEADER, head);
	long status = 0;
	CURLcode res = curl_easy_perform(c);
	if (res == CURLE_OK) curl_easy_getinfo(c, CURLINFO_RESPONSE_CODE, &status);
	curl_slist_free_all(head);
	got->why = res;
#if LIBCURL_VERSION_NUM < 0x074d00
	if (res == CURLE_SSL_CACERT_BADFILE && !builtIn) {
		builtIn = 1;
		got->len = 0;
		return request(c, stopper, method, path, token, body, bodyLen, timeout, got);
	}
#endif
	return status;
}

typedef struct {
	volatile int *percent, *stop;
} Watch;

static int onDownload(void *u, curl_off_t total, curl_off_t now, curl_off_t c, curl_off_t d) {
	(void)c, (void)d;
	Watch *w = u;
	if (w->percent && total > 0) __atomic_store_n(w->percent, (int)(now * 100 / total), __ATOMIC_SEQ_CST);
	return w->stop && __atomic_load_n(w->stop, __ATOMIC_SEQ_CST);
}

int webGet(const char *url, void *into, size_t cap, size_t *len, long timeout, volatile int *percent, volatile int *stop) {
	CURL *c = curl_easy_init();
	if (!c) return -1;
	Watch w = {percent, stop};
	Got got = {into, cap, 0, 0, "", 0};
	long status = 0;
	CURLcode res;
	for (;;) {
		got.len = 0;
		setup(c, url, timeout, &got);
		curl_easy_setopt(c, CURLOPT_XFERINFOFUNCTION, onDownload);
		curl_easy_setopt(c, CURLOPT_XFERINFODATA, &w);
		curl_easy_setopt(c, CURLOPT_HTTPGET, 1L);
		res = curl_easy_perform(c);
#if LIBCURL_VERSION_NUM < 0x074d00
		if (res == CURLE_SSL_CACERT_BADFILE && !builtIn) {
			builtIn = 1;
			continue;
		}
#endif
		break;
	}
	if (res == CURLE_OK) curl_easy_getinfo(c, CURLINFO_RESPONSE_CODE, &status);
	curl_easy_cleanup(c);
	*len = got.len;
	return res != CURLE_OK ? (int)res : status == 200 ? 0 : -1;
}

static void aad(Remote *r, const char *dir, char *out, size_t max) {
	snprintf(out, max, "eff1gy link %s %s", r->room, dir);
}

void remoteTrouble(Remote *r, int why, time_t now) {
	struct tm *t = gmtime(&now);
	char date[32] = "?";
	if (t) snprintf(date, sizeof(date), "%04d-%02d-%02d", t->tm_year + 1900, t->tm_mon + 1, t->tm_mday);
	// nothing before this build existed can be today
	if (now < 1796083200) snprintf(r->note, sizeof(r->note), "This %s thinks it's %s. Set the right date in its settings.", r->kind, date);
	else if (why == 35 || why == 51 || why == 60) snprintf(r->note, sizeof(r->note), "No secure connection (%d). Is it really %s? If not, fix the date.", why, date);
	else if (why == 6) snprintf(r->note, sizeof(r->note), "Can't find the relay (6). Is this %s on the internet?", r->kind);
	else snprintf(r->note, sizeof(r->note), "Can't reach the relay (%d). Trying again...", why);
}

void remoteRun(Remote *r) {
	CURL *c = curl_easy_init();
	mbedtls_gcm_context gcm;
	mbedtls_gcm_init(&gcm);
	mbedtls_gcm_setkey(&gcm, MBEDTLS_CIPHER_ID_AES, r->key, 256);
	uint8_t small[512];
	char path[96], ask[80], answer[80];
	aad(r, "ask", ask, sizeof(ask));
	aad(r, "answer", answer, sizeof(answer));
	int opened = 0;

	while (c && !stateIs(r, REMOTE_STOP)) {
		if (!opened) {
			char body[320];
			int n = snprintf(body, sizeof(body), "{\"room\":\"%s\",\"console\":\"%s\",\"phone\":\"%s\",\"kind\":\"%s\"}", r->room, r->consoleHash, r->phoneHash, r->kind);
			Got got = {small, sizeof(small), 0, 0, "", 0};
			long status = request(c, r, "POST", "/v1/link", NULL, body, n, 20, &got);
			if (status != 200) {
				r->up = 0;
				if (status) snprintf(r->note, sizeof(r->note), "The relay said no (%ld). Trying again...", status);
				else remoteTrouble(r, got.why, time(NULL));
				nap(4000);
				continue;
			}
			opened = 1;
			r->up = 1;
			snprintf(r->note, sizeof(r->note), "Waiting for Eff1gy");
		}

		Got got = {r->wire, WIRE_MAX, 0, 0, "", 0};
		snprintf(path, sizeof(path), "/v1/link/%s/next", r->room);
		long status = request(c, r, "GET", path, r->consoleToken, NULL, 0, 40, &got);
		if (status == 204) {
			r->up = 1;
			continue;
		}
		if (status == 404 || status == 410) {
			opened = 0;
			continue;
		}
		if (status != 200 || got.len < 28 || !got.id[0]) {
			r->up = 0;
			snprintf(r->note, sizeof(r->note), "Lost the relay for a moment...");
			nap(3000);
			continue;
		}
		r->up = 1;
		uint32_t len = (uint32_t)got.len - 28;
		// anything that doesn't open with our key didn't come from the phone with this code, so it's dropped
		if (mbedtls_gcm_auth_decrypt(&gcm, len, r->wire, 12, (const uint8_t *)ask, strlen(ask), r->wire + got.len - 16, 16, r->wire + 12, r->msg)) continue;
		r->msgLen = len;
		snprintf(r->msgId, sizeof(r->msgId), "%s", got.id);
		setState(r, REMOTE_ASKED);
		while (stateIs(r, REMOTE_ASKED)) nap(5);
		if (stateIs(r, REMOTE_STOP)) break;

		r->random(r->wire, 12);
		mbedtls_gcm_crypt_and_tag(&gcm, MBEDTLS_GCM_ENCRYPT, r->msgLen, r->wire, 12, (const uint8_t *)answer, strlen(answer), r->msg, r->wire + 12, 16, r->wire + 12 + r->msgLen);
		snprintf(path, sizeof(path), "/v1/link/%s/answer/%s", r->room, r->msgId);
		for (int tries = 0; tries < 3 && !stateIs(r, REMOTE_STOP); tries++) {
			Got back = {small, sizeof(small), 0, 0, "", 0};
			long s = request(c, r, "POST", path, r->consoleToken, r->wire, r->msgLen + 28, 300, &back);
			if (s == 200 || s == 404 || s == 410) break;
			nap(2000);
		}
		if (!stateIs(r, REMOTE_STOP)) setState(r, REMOTE_IDLE);
	}

	if (c && opened) {
		Got got = {small, sizeof(small), 0, 0, "", 0};
		snprintf(path, sizeof(path), "/v1/link/%s", r->room);
		request(c, NULL, "DELETE", path, r->consoleToken, NULL, 0, 5, &got);
	}
	if (c) curl_easy_cleanup(c);
	mbedtls_gcm_free(&gcm);
	r->up = 0;
	setState(r, REMOTE_DONE);
}

int remoteRequest(Remote *r, uint64_t *seq, char *cmd, size_t cmdMax, const uint8_t **body, uint32_t *bodyLen) {
	uint32_t nl = 0;
	while (nl < r->msgLen && r->msg[nl] != '\n') nl++;
	char line[200];
	uint32_t n = nl < sizeof(line) - 1 ? nl : sizeof(line) - 1;
	memcpy(line, r->msg, n);
	line[n] = 0;
	char *space = strchr(line, ' ');
	uint64_t s = strtoull(line, NULL, 10);
	if (nl >= r->msgLen || !space || !s) {
		remoteAnswer(r, s, "that request didn't make sense", NULL, 0);
		return -1;
	}
	// numbers only go up, so a request somebody saved and sent again gets nowhere
	if (s <= r->lastSeq) {
		remoteAnswer(r, s, "that request was already used", NULL, 0);
		return -1;
	}
	r->lastSeq = s;
	snprintf(cmd, cmdMax, "%s", space + 1);
	*seq = s;
	*body = r->msg + nl + 1;
	*bodyLen = r->msgLen - nl - 1;
	return 0;
}

void remoteAnswer(Remote *r, uint64_t seq, const char *err, const void *data, uint32_t size) {
	char head[160];
	if (!err && (uint64_t)size + sizeof(head) > REMOTE_MAX) err = "that's too big to send";
	int n = err ? snprintf(head, sizeof(head), "%llu ERR %s\n", (unsigned long long)seq, err) : snprintf(head, sizeof(head), "%llu OK %lu\n", (unsigned long long)seq, (unsigned long)size);
	if (err) size = 0;
	memmove(r->msg + n, data ? data : (const void *)"", size);
	memcpy(r->msg, head, n);
	r->msgLen = n + size;
	setState(r, REMOTE_ANSWERED);
}
