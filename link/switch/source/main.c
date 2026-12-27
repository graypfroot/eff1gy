#include <switch.h>
#include <arpa/inet.h>
#include <errno.h>
#include <fcntl.h>
#include <netinet/in.h>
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
#include "canvas.h"
#include "pieces.h"
#include "qr.h"
#include "remote.h"
#include "system.h"
#include "update.h"
#include "wave.h"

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
static char status[128] = "";
static u8 *buf;
static u8 *old;
static u32 shownIp;
static char *json;
static u8 *liveBuf;
static u8 *liveCheck;
static Pieces pieces;

static void show(const char *msg);

#define ICON 172
#define MAX_APPS 512

// names and icons get read once per game, not every time the list is asked for
typedef struct {
	u64 id;
	char name[64];
	u8 *icon;
} App;
static App apps[MAX_APPS];
static int appCount;

static App *appOf(u64 id) {
	for (int i = 0; i < appCount; i++)
		if (apps[i].id == id) return &apps[i];
	static App spare;
	App *a = appCount < MAX_APPS ? &apps[appCount] : &spare;
	memset(a, 0, sizeof(*a));
	a->id = id;
	NsApplicationControlData *ctl = malloc(sizeof(NsApplicationControlData));
	u64 got = 0;
	if (ctl && R_SUCCEEDED(nsGetApplicationControlData(NsApplicationControlSource_Storage, id, ctl, sizeof(*ctl), &got))) {
		const char *name = ctl->nacp.lang[0].name[0] ? ctl->nacp.lang[0].name : ctl->nacp.lang[1].name;
		snprintf(a->name, sizeof(a->name), "%.63s", name);
		if (a != &spare && strstr(a->name, "Pok") && got > sizeof(ctl->nacp)) {
			a->icon = malloc(ICON * ICON * 4);
			if (a->icon && !decodeIcon(ctl->icon, got - sizeof(ctl->nacp), a->icon, ICON)) {
				free(a->icon);
				a->icon = NULL;
			}
		}
		if (a != &spare) appCount++;
	}
	free(ctl);
	return a;
}

static void appName(u64 app, char *out, size_t max) {
	snprintf(out, max, "%s", appOf(app)->name);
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

static int fileIs(const char *path, const u8 *want, u32 size);

static int writeChunks(const char *path, const u8 *data, u32 size) {
	int bad = 0;
	for (u32 at = 0; at < size && !bad; at += CHUNK) {
		u32 n = size - at > CHUNK ? CHUNK : size - at;
		FILE *out = fopen(path, at ? "ab" : "wb");
		bad = !out || fwrite(data + at, 1, n, out) != n;
		if (out && fclose(out)) bad = 1;
		if (!bad) bad = R_FAILED(fsdevCommitDevice("save"));
	}
	return bad;
}

static int roomFor(u32 size) {
	FsFileSystem *fs = fsdevGetDeviceFileSystem("save");
	s64 left = 0;
	return fs && R_SUCCEEDED(fsFsGetFreeSpace(fs, "/", &left)) && left >= (s64)size + CHUNK;
}

static void dropStage(Found *f, const char *stage) {
	if (R_FAILED(fsdevMountSaveData("save", f->app, f->uid))) return;
	if (!remove(stage)) fsdevCommitDevice("save");
	fsdevUnmountDevice("save");
}

static int hasRoom(Found *f, u32 size) {
	if (R_FAILED(fsdevMountSaveData("save", f->app, f->uid))) return 0;
	int ok = roomFor(size);
	fsdevUnmountDevice("save");
	return ok;
}

static int writeFile(Found *f, const u8 *data, u32 size) {
	char path[32], stage[40];
	if (R_FAILED(fsdevMountSaveData("save", f->app, f->uid))) return -1;
	snprintf(path, sizeof(path), "save:/%s", f->file);
	snprintf(stage, sizeof(stage), "save:/%s.eff1gy", f->file);
	remove(stage);
	if (!roomFor(size)) {
		fsdevUnmountDevice("save");
		return -1;
	}
	int bad = writeChunks(stage, data, size) || !fileIs(stage, data, size);
	if (!bad) bad = remove(path) || rename(stage, path) || R_FAILED(fsdevCommitDevice("save"));
	fsdevUnmountDevice("save");
	if (bad) dropStage(f, stage);
	return bad ? -1 : 0;
}

static int fileIs(const char *path, const u8 *want, u32 size) {
	static u8 part[0x10000];
	FILE *in = fopen(path, "rb");
	int same = in != NULL;
	for (u32 at = 0; same && at < size; at += sizeof(part)) {
		u32 n = size - at < sizeof(part) ? size - at : sizeof(part);
		same = fread(part, 1, n, in) == n && !memcmp(part, want + at, n);
	}
	if (same) same = fgetc(in) == EOF;
	if (in) fclose(in);
	return same;
}

static int saveIs(Found *f, const u8 *want, u32 size) {
	char path[32];
	if (R_FAILED(fsdevMountSaveData("save", f->app, f->uid))) return 0;
	snprintf(path, sizeof(path), "save:/%s", f->file);
	int same = fileIs(path, want, size);
	fsdevUnmountDevice("save");
	return same;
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

static int backup(Found *f, const u8 *data, u32 size) {
	char dir[64], at[192], path[256];
	struct stat st;
	time_t now = time(NULL);
	struct tm *t = gmtime(&now);
	mkdir("sdmc:/eff1gy", 0777);
	mkdir("sdmc:/eff1gy/backups", 0777);
	snprintf(dir, sizeof(dir), "sdmc:/eff1gy/backups/%016lX", f->app);
	mkdir(dir, 0777);
	snprintf(at, sizeof(at), "%s/%04d%02d%02d-%02d%02d%02d-%016lX%016lX", dir, t->tm_year + 1900, t->tm_mon + 1, t->tm_mday, t->tm_hour, t->tm_min, t->tm_sec, f->uid.uid[0], f->uid.uid[1]);
	snprintf(path, sizeof(path), "%s-%s", at, f->file);
	for (int n = 2; !stat(path, &st); n++) {
		if (n > 99) return -1;
		snprintf(path, sizeof(path), "%s-%d-%s", at, n, f->file);
	}
	FILE *out = fopen(path, "wb");
	if (!out) return -1;
	int ok = fwrite(data, 1, size, out) == size;
	if (fclose(out)) ok = 0;
	if (ok && fileIs(path, data, size)) return 0;
	remove(path);
	return -1;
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
	char id[64], sum[72] = {0}, was[72] = {0};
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
		show("Finding the boxes...");
		int found = liveScan(stride, end, min, json, 64 * MAX_FOUND * 4);
		if (found < 0) {
			snprintf(status, sizeof(status), "Couldn't look inside the game");
			return nope(found == -2 ? "not enough memory to look inside the game" : "couldn't look inside the game, is Atmosphere running?");
		}
		snprintf(status, sizeof(status), found ? "Live editing" : "Couldn't find the boxes in the game");
		return fine(json, strlen(json));
	}

	if (sscanf(cmd, "READ %lx %lu", &addr, &size) == 2) {
		if (!liveBuf || size > LIVE_MAX || liveRead(addr, size, liveBuf)) return nope("can't read that part of the game");
		return fine(liveBuf, size);
	}

	if (sscanf(cmd, "WRITE %lx %lu %64s %64s", &addr, &size, sum, was) >= 3) {
		if (!liveCheck || size == 0 || size > LIVE_MAX) return nope("that write is too big");
		if (!body || bodyLen != size || !sameSum(body, size, sum)) return nope("the upload got changed on the way, nothing was written");
		int rc = liveWrite(addr, body, size, was[0] ? was : NULL, liveCheck);
		if (rc == -2) return nope("that slot didn't pass its checksum, nothing was written");
		if (rc == -4) return nope("the game changed that slot, nothing was written");
		if (rc) return nope("couldn't write to the game");
		snprintf(status, sizeof(status), "Live editing");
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

	if (sscanf(cmd, "PUT %63s %d %lu %64s %64s", id, &media, &size, sum, was) >= 4) {
		Found *f = lookup(id);
		u32 now = 0;
		if (!f || !old || size == 0 || size > MAX_SAVE) return nope("unknown save");
		if (!body || bodyLen != size || !sameSum(body, size, sum)) return nope("the upload got changed on the way, nothing was written");
		if (readFile(f, old, &now)) return nope("can't read the current save, close the game first");
		if (now != size) return nope("that save is the wrong size for this game");
		if (was[0] && !sameSum(old, now, was)) return nope("the save changed since Eff1gy opened it, nothing was written");
		if (!hasRoom(f, size)) return nope("there isn't room in the save to write it safely, nothing was written");
		if (backup(f, old, now)) {
			snprintf(status, sizeof(status), "Couldn't back up %s. Nothing was written.", f->name);
			return nope("couldn't back up the save to the SD card, nothing was written");
		}
		show("Writing the save. Don't close Eff1gy Link.");
		if (writeFile(f, body, size) || !saveIs(f, body, size)) {
			int back = saveIs(f, old, now) || (!writeFile(f, old, now) && saveIs(f, old, now));
			snprintf(status, sizeof(status), back ? "Couldn't write %s, old save put back." : "%s didn't check out. Backup is on the SD card.", f->name);
			return nope(back ? "couldn't write the save, the old one was put back" : "the save didn't check out after writing, the old one is in sd:/eff1gy/backups");
		}
		snprintf(status, sizeof(status), "Saved %s", f->name);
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
	char id[64], sum[72], was[72] = {0};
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
	if (sscanf(cmd, "PUTS %63s %d %u %64s %64s", id, &media, &len, sum, was) >= 4) {
		if (!piecesComplete(&pieces, len)) return nope("part of the save went missing, nothing was written");
		piecesDrop(&pieces);
		char put[320];
		snprintf(put, sizeof(put), "PUT %s %d %u %s %s", id, media, len, sum, was);
		return run(put, buf, len);
	}
	return run(cmd, body, bodyLen);
}

// looks for a newer link once when it opens. x gets it, puts it where this one is and starts it
enum { UPDATE_NONE, UPDATE_LOOKING, UPDATE_THERE, UPDATE_GETTING, UPDATE_HERE, UPDATE_FAILED };
static Update update;
static u8 *updateData;
static int updateState, updatePercent, updateStop, updateWhy, updateShown = -1;
static Thread updater;
static int updating;
static char self[512];

static int updateIs(void) {
	return __atomic_load_n(&updateState, __ATOMIC_SEQ_CST);
}

static void updateWork(void *arg) {
	(void)arg;
	int next;
	if (updateIs() == UPDATE_LOOKING) next = updateLook("switch", LINK_VERSION, &update, &updateStop) ? UPDATE_THERE : UPDATE_NONE;
	else {
		updateWhy = updateFetch("nro", &update, updateData, &updatePercent, &updateStop);
		next = updateWhy ? UPDATE_FAILED : UPDATE_HERE;
	}
	__atomic_store_n(&updateState, next, __ATOMIC_SEQ_CST);
}

static void updateJoin(void) {
	if (!updating) return;
	threadWaitForExit(&updater);
	threadClose(&updater);
	updating = 0;
}

static int updateStart(int state) {
	updateJoin();
	updateState = state;
	if (R_FAILED(threadCreate(&updater, updateWork, NULL, NULL, 0x40000, 0x2D, -2))) return 0;
	if (R_SUCCEEDED(threadStart(&updater))) return updating = 1;
	threadClose(&updater);
	return 0;
}

static void updateBegin(const char *path) {
	// without its own address there's nowhere to put a new one, and without a number there's nothing to compare
	if (!path || strncmp(path, "sdmc:/", 6) || strlen(path) > sizeof(self) - 5 || !strcmp(LINK_VERSION, "0.0.0") || !envHasNextLoad()) return;
	snprintf(self, sizeof(self), "%s", path);
	if (!updateStart(UPDATE_LOOKING)) updateState = UPDATE_NONE;
}

static void updateGet(void) {
	free(updateData);
	updateData = malloc(update.size);
	updatePercent = 0;
	if (!updateData || !updateStart(UPDATE_GETTING)) {
		updateState = UPDATE_THERE;
		snprintf(status, sizeof(status), "Not enough memory to update. Close the game and try again.");
	}
}

// the old one only goes away once the new one is written down and reads back the same
static int swapFile(const char *path, const u8 *data, u32 size) {
	char next[520], was[520];
	u8 *again = malloc(size);
	snprintf(next, sizeof(next), "%s.new", path);
	snprintf(was, sizeof(was), "%s.old", path);
	FILE *f = again ? fopen(next, "wb") : NULL;
	int ok = f && fwrite(data, 1, size, f) == size;
	if (f && fclose(f)) ok = 0;
	f = ok ? fopen(next, "rb") : NULL;
	ok = f && fread(again, 1, size, f) == size && !memcmp(again, data, size);
	if (f) fclose(f);
	free(again);
	if (ok) {
		remove(was);
		ok = !rename(path, was);
		if (ok && rename(next, path)) {
			rename(was, path);
			ok = 0;
		}
	}
	remove(ok ? was : next);
	return ok;
}

// 1 when the new one is in place and link should close, so the homebrew menu can start it
static int updateTick(int pressed) {
	int now = updateIs();
	if (pressed && (now == UPDATE_THERE || now == UPDATE_FAILED)) {
		updateGet();
		now = updateIs();
	}
	int what = now == UPDATE_GETTING ? 1000 + __atomic_load_n(&updatePercent, __ATOMIC_SEQ_CST) : now;
	if (what == updateShown) return 0;
	updateShown = what;
	if (now == UPDATE_THERE) snprintf(status, sizeof(status), "Eff1gy Link %s is out", update.version);
	if (now == UPDATE_GETTING) snprintf(status, sizeof(status), "Getting Eff1gy Link %s... %d%%", update.version, what - 1000);
	if (now == UPDATE_FAILED) snprintf(status, sizeof(status), "Update failed (%d)", updateWhy);
	if (now != UPDATE_HERE) return 0;
	if (swapFile(self, updateData, update.size)) {
		char args[516];
		snprintf(args, sizeof(args), "\"%s\"", self);
		if (R_SUCCEEDED(envSetNextLoad(self, args))) return 1;
		snprintf(status, sizeof(status), "Updated, reopen Eff1gy Link");
		updateState = UPDATE_NONE;
		return 0;
	}
	updateWhy = 0;
	updateState = updateShown = UPDATE_FAILED;
	snprintf(status, sizeof(status), "Couldn't write the update to the SD card");
	return 0;
}

static void updateEnd(void) {
	__atomic_store_n(&updateStop, 1, __ATOMIC_SEQ_CST);
	updateJoin();
	free(updateData);
	updateData = NULL;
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
	char cmd[320];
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

#define C_BACK 0x121215
#define C_PANEL 0x1A1A1F
#define C_TEXT 0xEDEDF2
#define C_DIM 0xA5A5B3
#define C_ACCENT 0x7FBCFF
#define C_GOOD 0x4CC38A
#define C_BAD 0xF2555A
#define SIDE 48
#define PER_PAGE 6

static int firstShown;
static Framebuffer screen;
static int screenOn;

// the wave moves on its own thread, so it keeps going while a save is on its way and can't hold one up either
static Thread painter;
static int painting, paintStop;
static Mutex frontLock;
static u8 front[SCREEN_W * SCREEN_H * 4];

static void paint(void) {
	u32 stride = 0;
	u8 *out = framebufferBegin(&screen, &stride);
	if (!out) return;
	mutexLock(&frontLock);
	waveFrame(armTicksToNs(armGetSystemTick()) / 1e9, front, out, stride);
	mutexUnlock(&frontLock);
	framebufferEnd(&screen);
}

static void paintLoop(void *arg) {
	(void)arg;
	while (!__atomic_load_n(&paintStop, __ATOMIC_SEQ_CST)) paint();
}

// every game here is a pokemon game, so the shelf leaves that part of the name off
static const char *shortName(const char *name) {
	if (strncmp(name, "Pok", 3)) return name;
	const char *p = strstr(name, "mon");
	if (!p) return name;
	for (p += 3; *p && ((u8)*p >= 0x80 || *p == ' ' || *p == ':'); p++);
	return *p ? p : name;
}

// a button and what it does, laid out from the right. returns where the next one ends
static int hint(int right, int y, const char *key, const char *what) {
	int w = canvasTextWidth(FONT_TEXT, what), x = right - w;
	canvasText(FONT_TEXT, x, y + 7, C_TEXT, what);
	x -= 38;
	canvasBox(x, y - 14, 28, 28, 14, C_TEXT, 255);
	canvasText(FONT_BOLD, x + 14 - canvasTextWidth(FONT_BOLD, key) / 2, y + 7, C_BACK, key);
	return x - 34;
}

static void drawQr(int right, int top) {
	// phones want 4 empty cells around it
	int cell = 6, side = (qrSize + 8) * cell, x = right - side + 4 * cell, y = top + 4 * cell;
	canvasBox(right - side, top, side, side, 10, 0xFFFFFF, 255);
	for (int j = 0; j < qrSize; j++)
		for (int i = 0; i < qrSize; i++)
			if (qr[j * qrSize + i]) canvasBox(x + i * cell, y + j * cell, cell, cell, 0, C_BACK, 255);
}

static void arrow(int x, int way) {
	for (int i = 0; i < 12; i++)
		for (int j = -12; j <= 12; j++) {
			int off = (j < 0 ? -j : j) - i;
			if (off >= -2 && off <= 1) canvasBox(way > 0 ? x + 12 - i : x + i, 198 + j, 1, 1, 0, C_DIM, off == -2 || off == 1 ? 130 : 255);
		}
}

static void drawShelf(void) {
	if (!foundCount) {
		canvasText(FONT_NOTE, SIDE, 220, C_DIM, "No Pok\xC3\xA9mon saves on this Switch");
		return;
	}
	if (firstShown > foundCount - PER_PAGE) firstShown = foundCount - PER_PAGE;
	if (firstShown < 0) firstShown = 0;
	for (int i = 0; i < PER_PAGE && firstShown + i < foundCount; i++) {
		Found *f = &found[firstShown + i];
		App *a = appOf(f->app);
		int x = SIDE + i * (ICON + 30), y = 112;
		if (a->icon) canvasImage(x, y, ICON, ICON, 20, a->icon);
		else canvasBox(x, y, ICON, ICON, 20, 0x2B2B33, 255);
		canvasTextFit(FONT_BOLD, x, y + ICON + 30, ICON, C_TEXT, shortName(f->name));
		canvasTextFit(FONT_SMALL, x, y + ICON + 53, ICON, C_DIM, f->user);
	}
	if (firstShown > 0) arrow(18, -1);
	if (firstShown + PER_PAGE < foundCount) arrow(SCREEN_W - 30, 1);
}

static void drawPanel(u32 ip) {
	const int x = SIDE, y = 374, w = SCREEN_W - 2 * SIDE, h = 264, in = x + 44;
	canvasBox(x, y, w, h, 16, C_PANEL, 135);
	canvasFrame(x, y, w, h, 16, 0xFFFFFF, 18);
	if (!ip) {
		canvasText(FONT_NOTE, in, y + 140, C_TEXT, "Not connected to Wi-Fi");
		return;
	}
	struct in_addr a = {ip};
	if (remoteOn) {
		char big[16];
		snprintf(big, sizeof(big), "%.4s %.4s", remote.code, remote.code + 4);
		canvasBox(in, y + 51, 12, 12, 6, remote.up ? C_GOOD : C_ACCENT, 255);
		canvasTextFit(FONT_NOTE, in + 24, y + 65, w - 232 - 130, C_DIM, remote.note);
		canvasText(FONT_CODE, in - 4, y + 160, C_ACCENT, big);
		canvasText(FONT_NOTE, in, y + 214, C_DIM, "graypfroot.github.io/eff1gy");
		if (qrSize) drawQr(x + w - 9, y + 9);
		return;
	}
	char big[16], at[48];
	snprintf(big, sizeof(big), "%.3s %.3s", code, code + 3);
	snprintf(at, sizeof(at), "IP %s", inet_ntoa(a));
	canvasText(FONT_NOTE, in, y + 65, C_DIM, "Type this code in Eff1gy");
	canvasText(FONT_CODE, in - 4, y + 160, C_ACCENT, big);
	canvasText(FONT_NOTE, in, y + 214, C_DIM, at);
}

static void drawAsk(void) {
	const int w = 640, h = 200, x = (SCREEN_W - w) / 2, y = (SCREEN_H - h) / 2;
	canvasBox(0, 0, SCREEN_W, SCREEN_H, 0, 0x000000, 165);
	canvasBox(x, y, w, h, 18, 0x222228, 255);
	canvasFrame(x, y, w, h, 18, 0xFFFFFF, 34);
	canvasText(FONT_TITLE, x + 40, y + 66, C_TEXT, "Let this phone or PC in?");
	canvasBox(x, y + h - 76, w, 1, 0, 0xFFFFFF, 24);
	hint(hint(x + w - 40, y + h - 38, "A", "Let it in"), y + h - 38, "B", "No");
}

static void draw(u32 ip) {
	canvasClear();
	canvasLogo(SIDE, 20);
	canvasText(FONT_TITLE, SIDE + 64, 53, C_TEXT, "Eff1gy Link");
	if (strcmp(LINK_VERSION, "0.0.0")) canvasText(FONT_SMALL, SIDE + 76 + canvasTextWidth(FONT_TITLE, "Eff1gy Link"), 53, C_DIM, LINK_VERSION);
	canvasBox(0, 88, SCREEN_W, 1, 0, 0xFFFFFF, 18);
	if (remoteOn && ip) {
		struct in_addr a = {ip};
		char pin[16], at[32];
		snprintf(pin, sizeof(pin), "%.3s %.3s", code, code + 3);
		snprintf(at, sizeof(at), "%s", inet_ntoa(a));
		int x = SCREEN_W - SIDE - canvasTextWidth(FONT_BOLD, pin);
		canvasText(FONT_BOLD, x, 51, C_TEXT, pin);
		x -= canvasTextWidth(FONT_TEXT, "Code  ");
		canvasText(FONT_TEXT, x, 51, C_DIM, "Code");
		x -= 30 + canvasTextWidth(FONT_BOLD, at);
		canvasText(FONT_BOLD, x, 51, C_TEXT, at);
		canvasText(FONT_TEXT, x - canvasTextWidth(FONT_TEXT, "On your PC  "), 51, C_DIM, "On your PC");
	}
	drawShelf();
	drawPanel(ip);
	canvasBox(SIDE, 655, SCREEN_W - 2 * SIDE, 1, 0, 0xFFFFFF, 34);
	int right = hint(SCREEN_W - SIDE, 688, "+", "Exit");
	if (ip) right = hint(right, 688, "Y", remoteOn ? "Internet off" : "Internet on");
	if (updateIs() == UPDATE_THERE || updateIs() == UPDATE_FAILED) right = hint(right, 688, "X", "Update");
	canvasTextFit(FONT_TEXT, SIDE, 695, right - SIDE, C_DIM, status);
	if (asking) drawAsk();
	if (!screenOn) return;
	mutexLock(&frontLock);
	memcpy(front, canvas, sizeof(front));
	mutexUnlock(&frontLock);
	if (!painting) paint();
}

static void show(const char *msg) {
	snprintf(status, sizeof(status), "%s", msg);
	draw(shownIp);
}

static int nonblocking(int sock) {
	return fcntl(sock, F_SETFL, fcntl(sock, F_GETFL, 0) | O_NONBLOCK);
}

int main(int argc, char **argv) {
	screenOn = R_SUCCEEDED(framebufferCreate(&screen, nwindowGetDefault(), SCREEN_W, SCREEN_H, PIXEL_FORMAT_RGBA_8888, 2));
	if (screenOn) {
		framebufferMakeLinear(&screen);
		// 30 times a second is plenty for something this slow
		nwindowSetSwapInterval(nwindowGetDefault(), 2);
		// its own core if link gets one, otherwise it waits its turn
		if (R_SUCCEEDED(threadCreate(&painter, paintLoop, NULL, NULL, 0x8000, 0x3B, 1)) || R_SUCCEEDED(threadCreate(&painter, paintLoop, NULL, NULL, 0x8000, 0x3B, -2))) {
			painting = R_SUCCEEDED(threadStart(&painter));
			if (!painting) threadClose(&painter);
		}
	}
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
	else if (!buf || !old) snprintf(status, sizeof(status), "Opened from the album, live editing only");
	loadCode();
	scan();
	if (net && ip) updateBegin(argc ? argv[0] : NULL);
	char shown[128] = "", shownNote[96] = "";
	int lastCount = -1, lastAsking = 0, lastOn = 0, lastUp = 0, lastFirst = 0;
	while (appletMainLoop()) {
		padUpdate(&pad);
		u64 down = padGetButtonsDown(&pad);
		if (down & HidNpadButton_Plus) break;
		if (down & HidNpadButton_AnyRight) firstShown += firstShown < foundCount - PER_PAGE;
		if (down & HidNpadButton_AnyLeft) firstShown -= firstShown > 0;
		if ((down & HidNpadButton_Y) && net && ip && json && !asking) remoteToggle();
		if (remoteOn && !asking && __atomic_load_n(&remote.state, __ATOMIC_SEQ_CST) == REMOTE_ASKED) {
			if (allowed) serveRemote(1);
			else {
				asking = 1;
				askedAt = time(NULL);
			}
		}
		if (updateTick((down & HidNpadButton_X) && !asking)) break;
		if (asking && ((down & (HidNpadButton_A | HidNpadButton_B)) || time(NULL) - askedAt > 60)) {
			asking = 0;
			allowed = (down & HidNpadButton_A) != 0;
			if (!allowed) snprintf(status, sizeof(status), "Said no to a phone or PC");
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
		if (strcmp(shown, status) || lastCount != foundCount || lastAsking != asking || lastOn != remoteOn || lastFirst != firstShown || (remoteOn && (strcmp(shownNote, remote.note) || lastUp != remote.up))) {
			draw(ip);
			snprintf(shown, sizeof(shown), "%s", status);
			if (remoteOn) snprintf(shownNote, sizeof(shownNote), "%s", remote.note);
			lastCount = foundCount;
			lastAsking = asking;
			lastOn = remoteOn;
			lastUp = remote.up;
			lastFirst = firstShown;
		}
		svcSleepThread(16000000LL);
	}

	updateEnd();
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
	for (int i = 0; i < appCount; i++) free(apps[i].icon);
	systemExit();
	if (painting) {
		__atomic_store_n(&paintStop, 1, __ATOMIC_SEQ_CST);
		threadWaitForExit(&painter);
		threadClose(&painter);
	}
	if (screenOn) framebufferClose(&screen);
	return 0;
}
