#include <switch.h>
#include <arpa/inet.h>
#include <errno.h>
#include <fcntl.h>
#include <netinet/in.h>
#include <stdarg.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <time.h>
#include <unistd.h>
#include <curl/curl.h>
#include "live.h"
#include "auth.h"
#include "pieces.h"
#include "qr.h"
#include "remote.h"

#define TCP_PORT 48230
#define UDP_PORT 48231
#define MAX_SAVE (32 * 1024 * 1024)
#define MAX_FOUND 32
#define CHUNK (512 * 1024)
#define SWITCH_SAVE 4
#define LIVE_MAX (1024 * 1024)
#define HOME_APP 0x010015F008C54000ULL

typedef struct {
	u64 app;
	AccountUid uid;
	char name[64];
	char user[33];
	char file[16];
	u32 size;
} Found;

static const char *FILES[] = {"main", "SaveData.bin", "savedata.bin"};
static Found found[MAX_FOUND];
static int foundCount;
static char status[128] = "Waiting for Eff1gy";
static u8 *buf;
static u8 *old;
static u32 shownIp;
static char *json;
static u8 *liveBuf;
static u8 *liveCheck;
static Pieces pieces;

static void show(const char *msg);

static void appName(u64 app, char *out, size_t max) {
	NsApplicationControlData *ctl = malloc(sizeof(NsApplicationControlData));
	u64 got = 0;
	out[0] = 0;
	if (ctl && R_SUCCEEDED(nsGetApplicationControlData(NsApplicationControlSource_Storage, app, ctl, sizeof(*ctl), &got))) {
		const char *name = ctl->nacp.lang[0].name[0] ? ctl->nacp.lang[0].name : ctl->nacp.lang[1].name;
		snprintf(out, max, "%.63s", name);
	}
	free(ctl);
}

static void userName(AccountUid uid, char *out, size_t max) {
	AccountProfile profile;
	AccountProfileBase base;
	out[0] = 0;
	if (R_FAILED(accountGetProfile(&profile, uid))) return;
	if (R_SUCCEEDED(accountProfileGet(&profile, NULL, &base))) snprintf(out, max, "%s", base.nickname);
	accountProfileClose(&profile);
}

static void scan(void) {
	FsSaveDataInfoReader reader;
	FsSaveDataInfo info;
	s64 total = 0;
	foundCount = 0;
	if (R_FAILED(fsOpenSaveDataInfoReader(&reader, FsSaveDataSpaceId_User))) return;
	while (foundCount < MAX_FOUND && R_SUCCEEDED(fsSaveDataInfoReaderRead(&reader, &info, 1, &total)) && total) {
		if (info.save_data_type != FsSaveDataType_Account) continue;
		Found f = {0};
		f.app = info.application_id;
		f.uid = info.uid;
		appName(f.app, f.name, sizeof(f.name));
		// pokemon home keeps its own data in a save too. that's not a game, so link doesn't go near it
		if (!strstr(f.name, "Pok") || f.app == HOME_APP || strstr(f.name, "HOME")) continue;
		if (R_FAILED(fsdevMountSaveData("save", f.app, f.uid))) continue;
		for (size_t i = 0; i < sizeof(FILES) / sizeof(FILES[0]) && !f.file[0]; i++) {
			char path[32];
			struct stat st;
			snprintf(path, sizeof(path), "save:/%s", FILES[i]);
			if (stat(path, &st) || st.st_size <= 0 || st.st_size > MAX_SAVE) continue;
			snprintf(f.file, sizeof(f.file), "%s", FILES[i]);
			f.size = (u32)st.st_size;
		}
		fsdevUnmountDevice("save");
		if (!f.file[0]) continue;
		userName(f.uid, f.user, sizeof(f.user));
		found[foundCount++] = f;
	}
	fsSaveDataInfoReaderClose(&reader);
}

static int readFile(Found *f, u8 *into, u32 *size) {
	char path[32];
	if (R_FAILED(fsdevMountSaveData("save", f->app, f->uid))) return -1;
	snprintf(path, sizeof(path), "save:/%s", f->file);
	FILE *in = fopen(path, "rb");
	int ok = 0;
	if (in) {
		fseek(in, 0, SEEK_END);
		long n = ftell(in);
		fseek(in, 0, SEEK_SET);
		ok = n > 0 && n <= MAX_SAVE && fread(into, 1, n, in) == (size_t)n;
		if (ok) *size = (u32)n;
		fclose(in);
	}
	fsdevUnmountDevice("save");
	return ok ? 0 : -1;
}

static int writeFile(Found *f, const u8 *data, u32 size) {
	char path[32];
	if (R_FAILED(fsdevMountSaveData("save", f->app, f->uid))) return -1;
	snprintf(path, sizeof(path), "save:/%s", f->file);
	int bad = 0;
	for (u32 at = 0; at < size && !bad; at += CHUNK) {
		u32 n = size - at > CHUNK ? CHUNK : size - at;
		FILE *out = fopen(path, at ? "ab" : "wb");
		bad = !out || fwrite(data + at, 1, n, out) != n;
		if (out) fclose(out);
		if (!bad) bad = R_FAILED(fsdevCommitDevice("save"));
	}
	fsdevUnmountDevice("save");
	return bad ? -1 : 0;
}

static int later(int n, int *waited) {
	if (n >= 0 || (errno != EAGAIN && errno != EWOULDBLOCK && errno != EINTR) || ++*waited > 30000) return 0;
	svcSleepThread(1000000LL);
	return 1;
}

static int sendAll(int sock, const void *data, u32 size) {
	const u8 *p = data;
	int waited = 0;
	while (size) {
		int n = send(sock, p, size > 0x10000 ? 0x10000 : size, 0);
		if (later(n, &waited)) continue;
		if (n <= 0) return -1;
		waited = 0;
		p += n;
		size -= n;
	}
	return 0;
}

static int recvAll(int sock, void *data, u32 size) {
	u8 *p = data;
	int waited = 0;
	while (size) {
		int n = recv(sock, p, size > 0x10000 ? 0x10000 : size, 0);
		if (later(n, &waited)) continue;
		if (n <= 0) return -1;
		waited = 0;
		p += n;
		size -= n;
	}
	return 0;
}

static int recvLine(int sock, char *line, int max) {
	int n = 0, waited = 0;
	while (n < max - 1) {
		char c;
		int got = recv(sock, &c, 1, 0);
		if (later(got, &waited)) continue;
		if (got != 1) return -1;
		if (c == '\n') break;
		line[n++] = c;
	}
	line[n] = 0;
	return n;
}

static void reply(int sock, const char *err, const void *data, u32 size) {
	char line[160];
	if (err) {
		snprintf(line, sizeof(line), "ERR %s\n", err);
		sendAll(sock, line, strlen(line));
		return;
	}
	snprintf(line, sizeof(line), "OK %lu\n", (unsigned long)size);
	if (!sendAll(sock, line, strlen(line)) && size) sendAll(sock, data, size);
}

static int quoted(char *out, int max, const char *s) {
	int n = 0;
	for (; *s && n < max - 2; s++) {
		if (*s == '"' || *s == '\\') out[n++] = '\\';
		if ((unsigned char)*s >= 0x20) out[n++] = *s;
	}
	out[n] = 0;
	return n;
}

static void idOf(Found *f, char *out, size_t max) {
	snprintf(out, max, "%016lX-%016lX%016lX", f->app, f->uid.uid[0], f->uid.uid[1]);
}

static Found *lookup(const char *id) {
	char mine[64];
	for (int i = 0; i < foundCount; i++) {
		idOf(&found[i], mine, sizeof(mine));
		if (!strcasecmp(mine, id)) return &found[i];
	}
	return NULL;
}

static void backup(Found *f, const u8 *data, u32 size) {
	char dir[64], path[160];
	time_t now = time(NULL);
	struct tm *t = gmtime(&now);
	mkdir("sdmc:/eff1gy", 0777);
	mkdir("sdmc:/eff1gy/backups", 0777);
	snprintf(dir, sizeof(dir), "sdmc:/eff1gy/backups/%016lX", f->app);
	mkdir(dir, 0777);
	snprintf(path, sizeof(path), "%s/%04d%02d%02d-%02d%02d%02d-%s", dir, t->tm_year + 1900, t->tm_mon + 1, t->tm_mday, t->tm_hour, t->tm_min, t->tm_sec, f->file);
	FILE *out = fopen(path, "wb");
	if (!out) return;
	fwrite(data, 1, size, out);
	fclose(out);
}

static char code[8];

static void loadCode(void) {
	FILE *in = fopen("sdmc:/eff1gy/link-code.txt", "r");
	if (in) {
		int ok = fscanf(in, "%6s", code) == 1 && strlen(code) == 6;
		fclose(in);
		if (ok) return;
	}
	u32 r = 0;
	randomGet(&r, sizeof(r));
	snprintf(code, sizeof(code), "%06lu", (unsigned long)(r % 1000000));
	mkdir("sdmc:/eff1gy", 0777);
	FILE *out = fopen("sdmc:/eff1gy/link-code.txt", "w");
	if (out) {
		fputs(code, out);
		fclose(out);
	}
}

static char nonce[33];
static int strikes;
static time_t firstStrike, lockedUntil;

static void strike(void) {
	time_t now = time(NULL);
	if (now - firstStrike > 600) {
		firstStrike = now;
		strikes = 0;
	}
	if (++strikes >= 5) {
		lockedUntil = now + 300;
		strikes = 0;
	}
	svcSleepThread(1000000000LL);
}

// the pc proves it knows the code by signing this connection's nonce, so the code itself never crosses the wifi
static const char *paired(char *line) {
	if (strlen(line) < 66 || line[64] != ' ') {
		strike();
		return NULL;
	}
	const char *cmd = line + 65;
	char msg[300], hex[65];
	u8 mac[32];
	snprintf(msg, sizeof(msg), "%s %s", nonce, cmd);
	hmacSha256(code, strlen(code), msg, strlen(msg), mac);
	toHex(mac, 32, hex);
	if (!sameHex(hex, line, 64)) {
		strike();
		return NULL;
	}
	return cmd;
}

static int sameSum(const u8 *data, u64 size, const char *want) {
	u8 sum[32];
	char hex[65];
	sha256(data, size, sum);
	toHex(sum, 32, hex);
	return strlen(want) == 64 && sameHex(hex, want, 64);
}

typedef struct {
	const char *err;
	const void *data;
	u32 size;
} Reply;

static Reply fine(const void *data, u32 size) {
	return (Reply){NULL, data, size};
}

static Reply nope(const char *err) {
	return (Reply){err, NULL, 0};
}

// one request, from the pc on the wifi or a phone over the internet. body is what a PUT or WRITE brings along
static Reply run(const char *cmd, const u8 *body, u64 bodyLen) {
	char id[64], sum[72] = {0};
	int media = 0;
	unsigned long size = 0;

	if (!strcmp(cmd, "LIST")) {
		scan();
		int n = snprintf(json, 64 * MAX_FOUND * 4, "[");
		for (int i = 0; i < foundCount; i++) {
			char key[64], name[96], user[64];
			idOf(&found[i], key, sizeof(key));
			quoted(name, sizeof(name), found[i].name);
			quoted(user, sizeof(user), found[i].user);
			n += snprintf(json + n, 64 * MAX_FOUND * 4 - n, "%s{\"id\":\"%s\",\"media\":%d,\"size\":%lu,\"name\":\"%s\",\"user\":\"%s\",\"file\":\"%s\"}",
				i ? "," : "", key, SWITCH_SAVE, (unsigned long)found[i].size, name, user, found[i].file);
		}
		n += snprintf(json + n, 64 * MAX_FOUND * 4 - n, "]");
		snprintf(status, sizeof(status), "Eff1gy connected, %d save%s", foundCount, foundCount == 1 ? "" : "s");
		return fine(json, n);
	}

	unsigned long addr = 0;
	unsigned stride = 0, end = 0, min = 0;
	if (!strcmp(cmd, "GAME")) {
		u64 title = 0;
		char name[64], safe[96];
		if (liveGame(&title)) return nope("no game running, start it, press HOME and open Eff1gy Link from the album");
		appName(title, name, sizeof(name));
		quoted(safe, sizeof(safe), name);
		int n = snprintf(json, 64 * MAX_FOUND * 4, "{\"app\":\"%016lX\",\"name\":\"%s\"}", title, safe);
		return fine(json, n);
	}

	if (sscanf(cmd, "SCAN %x %x %u", &stride, &end, &min) == 3) {
		show("Looking for the boxes in the game...");
		int found = liveScan(stride, end, min, json, 64 * MAX_FOUND * 4);
		if (found < 0) {
			snprintf(status, sizeof(status), "Couldn't look inside the game");
			return nope(found == -2 ? "not enough memory to look inside the game" : "couldn't look inside the game, is Atmosphere running?");
		}
		snprintf(status, sizeof(status), found ? "Live editing. Go back to the game and save when you're done." : "Couldn't find the boxes in the game");
		return fine(json, strlen(json));
	}

	if (sscanf(cmd, "READ %lx %lu", &addr, &size) == 2) {
		if (!liveBuf || size > LIVE_MAX || liveRead(addr, size, liveBuf)) return nope("can't read that part of the game");
		return fine(liveBuf, size);
	}

	if (sscanf(cmd, "WRITE %lx %lu %64s", &addr, &size, sum) == 3) {
		if (!liveCheck || size == 0 || size > LIVE_MAX) return nope("that write is too big");
		if (!body || bodyLen != size || !sameSum(body, size, sum)) return nope("the upload got changed on the way, nothing was written");
		int rc = liveWrite(addr, body, size, liveCheck);
		if (rc == -2) return nope("that slot didn't pass its checksum, nothing was written");
		if (rc) return nope("couldn't write to the game");
		snprintf(status, sizeof(status), "Live editing. Go back to the game and save when you're done.");
		return fine(NULL, 0);
	}

	if (sscanf(cmd, "GET %63s %d", id, &media) == 2) {
		Found *f = lookup(id);
		u32 got = 0;
		piecesDrop(&pieces);
		if (!f || !buf || readFile(f, buf, &got)) return nope("can't read that save, close the game first");
		snprintf(status, sizeof(status), "Sent %s to Eff1gy", f->name);
		return fine(buf, got);
	}

	if (sscanf(cmd, "PUT %63s %d %lu %64s", id, &media, &size, sum) == 4) {
		Found *f = lookup(id);
		u32 now = 0;
		if (!f || !old || size == 0 || size > MAX_SAVE) return nope("unknown save");
		if (!body || bodyLen != size || !sameSum(body, size, sum)) return nope("the upload got changed on the way, nothing was written");
		if (readFile(f, old, &now)) return nope("can't read the current save, close the game first");
		backup(f, old, now);
		show("Writing the save. Don't close Eff1gy Link.");
		if (writeFile(f, body, size)) {
			writeFile(f, old, now);
			snprintf(status, sizeof(status), "Couldn't write %s, old save put back.", f->name);
			return nope("couldn't write the save, the old one was put back");
		}
		u32 check = 0;
		if (readFile(f, old, &check) || check != size || memcmp(old, body, size)) {
			snprintf(status, sizeof(status), "%s didn't check out. Backup is on the SD card.", f->name);
			return nope("the save didn't check out after writing, the old one is in sd:/eff1gy/backups");
		}
		snprintf(status, sizeof(status), "Saved %s. Old save backed up.", f->name);
		return fine(NULL, 0);
	}

	return nope("unknown request");
}

static void handle(int sock) {
	char line[300], id[64], sum[72];
	int media = 0;
	unsigned long size = 0, addr = 0;
	u8 seed[16];
	randomGet(seed, sizeof(seed));
	toHex(seed, sizeof(seed), nonce);
	char hello[64];
	snprintf(hello, sizeof(hello), "EFF1GY 2 %s\n", nonce);
	if (sendAll(sock, hello, strlen(hello))) return;
	if (time(NULL) < lockedUntil) return reply(sock, "too many wrong codes, wait a few minutes", NULL, 0);
	if (recvLine(sock, line, sizeof(line)) < 0) return;
	const char *cmd = paired(line);
	if (!cmd) {
		snprintf(status, sizeof(status), "Someone tried a wrong code");
		return reply(sock, "wrong code", NULL, 0);
	}
	Reply r;
	if (sscanf(cmd, "PUT %63s %d %lu %64s", id, &media, &size, sum) == 4) {
		if (!lookup(id) || !buf || !old || size == 0 || size > MAX_SAVE) return reply(sock, "unknown save", NULL, 0);
		piecesDrop(&pieces);
		if (recvAll(sock, buf, size)) return;
		r = run(cmd, buf, size);
	} else if (sscanf(cmd, "WRITE %lx %lu %64s", &addr, &size, sum) == 3) {
		if (!liveBuf || !liveCheck || size == 0 || size > LIVE_MAX) return reply(sock, "that write is too big", NULL, 0);
		if (recvAll(sock, liveBuf, size)) return;
		r = run(cmd, liveBuf, size);
	} else r = run(cmd, NULL, 0);
	reply(sock, r.err, r.data, r.size);
}

// over the internet a save goes in pieces: OPEN then PIECE to read one, STAGE, FILL and PUTS to write one.
// the last one is a normal PUT of everything that came in, checksum and backup and all
static Reply runPieces(const char *cmd, const u8 *body, u32 bodyLen) {
	static char head[96];
	char id[64], sum[72];
	int media = 0;
	unsigned at = 0, len = 0;

	if (sscanf(cmd, "OPEN %63s %d", id, &media) == 2) {
		Found *f = lookup(id);
		u32 got = 0;
		piecesDrop(&pieces);
		if (!f || !buf || readFile(f, buf, &got)) return nope("can't read that save, close the game first");
		piecesOut(&pieces, buf, got);
		snprintf(status, sizeof(status), "Sending %s to Eff1gy", f->name);
		return fine(head, snprintf(head, sizeof(head), "%u %s", pieces.size, pieces.sum));
	}
	if (sscanf(cmd, "PIECE %u %u", &at, &len) == 2) {
		const u8 *part = piecesTake(&pieces, at, len);
		return part ? fine(part, len) : nope("that save isn't open anymore, open it again");
	}
	if (sscanf(cmd, "STAGE %u", &len) == 1) {
		if (!buf || !old) return nope("there's no room for saves while a game is open, close it first");
		if (!len || len > MAX_SAVE) return nope("that save is too big");
		piecesIn(&pieces, buf, len);
		return fine(NULL, 0);
	}
	if (sscanf(cmd, "FILL %u", &at) == 1) return piecesAdd(&pieces, at, body, bodyLen) ? nope("part of the save went missing, nothing was written") : fine(NULL, 0);
	if (sscanf(cmd, "PUTS %63s %d %u %64s", id, &media, &len, sum) == 4) {
		if (!piecesComplete(&pieces, len)) return nope("part of the save went missing, nothing was written");
		piecesDrop(&pieces);
		char put[200];
		snprintf(put, sizeof(put), "PUT %s %d %u %s", id, media, len, sum);
		return run(put, buf, len);
	}
	return run(cmd, body, bodyLen);
}

// internet mode. y turns it on with a new code, a phone has to be allowed with a before it can do anything
static Remote remote;
static Thread worker;
static int remoteOn, allowed, asking;
static time_t askedAt;
static u8 qr[QR_MAX * QR_MAX];
static int qrSize;

static void work(void *arg) {
	remoteRun(arg);
}

static void remoteToggle(void) {
	if (remoteOn) {
		__atomic_store_n(&remote.state, REMOTE_STOP, __ATOMIC_SEQ_CST);
		threadWaitForExit(&worker);
		threadClose(&worker);
		remoteFree(&remote);
		piecesDrop(&pieces);
		remoteOn = allowed = asking = 0;
		appletSetMediaPlaybackState(false);
		return;
	}
	if (!remoteSetup(&remote, "Switch", randomGet)) {
		snprintf(status, sizeof(status), "Not enough memory for internet mode");
		return;
	}
	if (R_FAILED(threadCreate(&worker, work, &remote, NULL, 0x40000, 0x2D, -2))) {
		remoteFree(&remote);
		snprintf(status, sizeof(status), "Couldn't start internet mode");
		return;
	}
	if (R_FAILED(threadStart(&worker))) {
		threadClose(&worker);
		remoteFree(&remote);
		snprintf(status, sizeof(status), "Couldn't start internet mode");
		return;
	}
	remoteOn = 1;
	// going to sleep would drop the connection halfway through an edit
	appletSetMediaPlaybackState(true);
	char url[96];
	snprintf(url, sizeof(url), REMOTE_URL "%s", remote.code);
	qrSize = qrMake(url, qr);
}

static void serveRemote(int allow) {
	u64 seq;
	char cmd[200];
	const u8 *body;
	u32 len;
	if (remoteRequest(&remote, &seq, cmd, sizeof(cmd), &body, &len)) return;
	if (!allow) return remoteAnswer(&remote, seq, "the Switch said no", NULL, 0);
	Reply r = runPieces(cmd, body, len);
	remoteAnswer(&remote, seq, r.err, r.data, r.size);
}



static void answerFind(int udp) {
	char msg[32];
	struct sockaddr_in from;
	socklen_t len = sizeof(from);
	int n = recvfrom(udp, msg, sizeof(msg) - 1, 0, (struct sockaddr *)&from, &len);
	if (n <= 0) return;
	msg[n] = 0;
	if (strncmp(msg, "EFF1GY?", 7)) return;
	char out[96];
	int k = snprintf(out, sizeof(out), "{\"app\":\"eff1gy-link\",\"v\":2,\"console\":\"Switch\",\"port\":%d}", TCP_PORT);
	sendto(udp, out, k, 0, (struct sockaddr *)&from, len);
}

// the switch's text screen only knows plain letters, so pokemon loses its accent and anything else turns into a ?
static void plain(char *s) {
	char *out = s;
	for (unsigned char *p = (unsigned char *)s; *p;) {
		if (*p < 0x80) {
			*out++ = *p++;
			continue;
		}
		*out++ = p[0] == 0xC3 && (p[1] == 0xA9 || p[1] == 0x89) ? 'e' : '?';
		p++;
		while ((*p & 0xC0) == 0x80) p++;
	}
	*out = 0;
}

// with the qr code up the text only gets the left side, so it breaks lines at spaces instead of running into it
static void say(const char *fmt, ...) {
	char text[256];
	va_list args;
	va_start(args, fmt);
	vsnprintf(text, sizeof(text), fmt, args);
	va_end(args);
	plain(text);
	int wide = remoteOn ? 37 : 79;
	const char *p = text;
	while ((int)strlen(p) > wide) {
		int n = wide;
		while (n > 0 && p[n] != ' ') n--;
		if (!n) n = wide;
		printf("%.*s\n", n, p);
		p += n;
		while (*p == ' ') p++;
	}
	printf("%s\n", p);
}

// every module is one blank character, white ones get a white background
static void drawQr(void) {
	int side = qrSize + 8, left = 80 - side, top = (45 - side) / 2 + 1;
	for (int y = 0; y < side; y++) {
		printf("\x1b[%d;%dH", top + y, left);
		int was = -1;
		for (int x = 0; x < side; x++) {
			int mx = x - 4, my = y - 4;
			int dark = mx >= 0 && my >= 0 && mx < qrSize && my < qrSize && qr[my * qrSize + mx];
			if (dark != was) printf(dark ? "\x1b[40m" : "\x1b[47m");
			was = dark;
			putchar(' ');
		}
		printf("\x1b[0m");
	}
}

static void draw(u32 ip) {
	consoleClear();
	say("Eff1gy Link");
	say("");
	if (!ip) {
		say("Connect this Switch to Wi-Fi, then open Eff1gy Link again.");
	} else {
		struct in_addr a = {ip};
		say("Open Eff1gy on your PC, it finds this Switch on its own.");
		say("");
		say("This Switch: %s", inet_ntoa(a));
		say("Code: %s", code);
		say("");
		if (remoteOn) {
			say("Phone or browser: scan the QR code, or type this code in Eff1gy");
			printf("\x1b[32;1m  %.4s-%.4s\x1b[0m\n", remote.code, remote.code + 4);
			say("%s", remote.note);
		} else say("Y: use Eff1gy from a phone or browser");
		say("");
		say("To edit a game live: start it, press HOME, then open Eff1gy Link from the album.");
	}
	say("");
	say("Saves:");
	if (!foundCount) say("  none found");
	int most = remoteOn ? 14 : MAX_FOUND;
	for (int i = 0; i < foundCount && i < most; i++) say("  %s (%s)", found[i].name, found[i].user);
	if (foundCount > most) say("  and %d more", foundCount - most);
	say("");
	say("%s", status);
	say("");
	if (asking) {
		printf("\x1b[33;1m");
		say("A phone or browser wants to connect.");
		say("A: allow   B: refuse");
		printf("\x1b[0m\n");
	}
	if (remoteOn) say("Y: internet mode off");
	say("+: exit");
	if (remoteOn && qrSize) drawQr();
	consoleUpdate(NULL);
}

static void show(const char *msg) {
	snprintf(status, sizeof(status), "%s", msg);
	draw(shownIp);
}

static int nonblocking(int sock) {
	return fcntl(sock, F_SETFL, fcntl(sock, F_GETFL, 0) | O_NONBLOCK);
}

int main(int argc, char **argv) {
	consoleInit(NULL);
	padConfigureInput(1, HidNpadStyleSet_NpadStandard);
	PadState pad;
	padInitializeDefault(&pad);
	nsInitialize();
	if (R_FAILED(accountInitialize(AccountServiceType_Application))) accountInitialize(AccountServiceType_System);
	buf = malloc(MAX_SAVE);
	old = malloc(MAX_SAVE);
	json = malloc(64 * MAX_FOUND * 4);
	liveBuf = malloc(LIVE_MAX);
	liveCheck = malloc(LIVE_MAX);
	int net = R_SUCCEEDED(socketInitializeDefault());
	u32 ip = 0;
	if (net) curl_global_init(CURL_GLOBAL_DEFAULT);
	if (net && R_SUCCEEDED(nifmInitialize(NifmServiceType_User))) nifmGetCurrentIpAddress(&ip);
	shownIp = ip;
	int tcp = -1, udp = -1;

	if (net && ip) {
		struct sockaddr_in addr = {0};
		addr.sin_family = AF_INET;
		addr.sin_addr.s_addr = INADDR_ANY;
		tcp = socket(AF_INET, SOCK_STREAM, 0);
		addr.sin_port = htons(TCP_PORT);
		if (tcp < 0 || bind(tcp, (struct sockaddr *)&addr, sizeof(addr)) || listen(tcp, 2)) snprintf(status, sizeof(status), "Couldn't open a connection");
		else nonblocking(tcp);
		udp = socket(AF_INET, SOCK_DGRAM, 0);
		addr.sin_port = htons(UDP_PORT);
		if (udp >= 0 && !bind(udp, (struct sockaddr *)&addr, sizeof(addr))) nonblocking(udp);
	}

	if (!json) snprintf(status, sizeof(status), "Not enough memory to start");
	else if (!buf || !old) snprintf(status, sizeof(status), "Only live editing works from the album. Close the game to move saves.");
	loadCode();
	scan();
	char shown[128] = "", shownNote[96] = "";
	int lastCount = -1, lastAsking = 0, lastOn = 0;
	while (appletMainLoop()) {
		padUpdate(&pad);
		u64 down = padGetButtonsDown(&pad);
		if (down & HidNpadButton_Plus) break;
		if ((down & HidNpadButton_Y) && net && ip && json && !asking) remoteToggle();
		if (remoteOn && !asking && __atomic_load_n(&remote.state, __ATOMIC_SEQ_CST) == REMOTE_ASKED) {
			if (allowed) serveRemote(1);
			else {
				asking = 1;
				askedAt = time(NULL);
			}
		}
		if (asking && ((down & (HidNpadButton_A | HidNpadButton_B)) || time(NULL) - askedAt > 60)) {
			asking = 0;
			allowed = (down & HidNpadButton_A) != 0;
			if (!allowed) snprintf(status, sizeof(status), "Said no to a phone or browser");
			serveRemote(allowed);
		}
		if (udp >= 0) answerFind(udp);
		if (tcp >= 0 && json) {
			struct sockaddr_in from;
			socklen_t len = sizeof(from);
			int client = accept(tcp, (struct sockaddr *)&from, &len);
			if (client >= 0) {
				fcntl(client, F_SETFL, fcntl(client, F_GETFL, 0) & ~O_NONBLOCK);
				handle(client);
				close(client);
			}
		}
		if (strcmp(shown, status) || lastCount != foundCount || lastAsking != asking || lastOn != remoteOn || (remoteOn && strcmp(shownNote, remote.note))) {
			draw(ip);
			snprintf(shown, sizeof(shown), "%s", status);
			if (remoteOn) snprintf(shownNote, sizeof(shownNote), "%s", remote.note);
			lastCount = foundCount;
			lastAsking = asking;
			lastOn = remoteOn;
		}
		svcSleepThread(16000000LL);
	}

	if (remoteOn) remoteToggle();
	if (tcp >= 0) close(tcp);
	if (udp >= 0) close(udp);
	if (net) curl_global_cleanup();
	nifmExit();
	if (net) socketExit();
	free(buf);
	free(old);
	free(json);
	free(liveBuf);
	free(liveCheck);
	liveExit();
	accountExit();
	nsExit();
	consoleExit(NULL);
	return 0;
}
