#include <3ds.h>
#include <arpa/inet.h>
#include <errno.h>
#include <fcntl.h>
#include <malloc.h>
#include <netinet/in.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <time.h>
#include <unistd.h>
#include <curl/curl.h>
#include "auth.h"
#include "qr.h"
#include "remote.h"

#define TCP_PORT 48230
#define UDP_PORT 48231
#define SOC_SIZE 0x100000
#define MAX_SAVE (2 * 1024 * 1024)
#define MAX_FOUND 16
#define DS_CARD 3
#define DS_SAVE 0x80000
#define DS_SECTOR 0x10000
#define DS_PAGE 0x100

typedef struct {
	u64 id;
	const char *name;
} Game;

typedef struct {
	u64 id;
	FS_MediaType media;
	const char *name;
	u32 size;
} Found;

static const Game GAMES[] = {
	{0x0004000000055D00ULL, "Pokemon X"},
	{0x0004000000055E00ULL, "Pokemon Y"},
	{0x000400000011C400ULL, "Pokemon Omega Ruby"},
	{0x000400000011C500ULL, "Pokemon Alpha Sapphire"},
	{0x0004000000164800ULL, "Pokemon Sun"},
	{0x0004000000175E00ULL, "Pokemon Moon"},
	{0x00040000001B5000ULL, "Pokemon Ultra Sun"},
	{0x00040000001B5100ULL, "Pokemon Ultra Moon"},
};

typedef struct {
	const char *prefix;
	const char *name;
} DsGame;

static const DsGame DS_GAMES[] = {
	{"ADA", "Pokemon Diamond"},
	{"APA", "Pokemon Pearl"},
	{"CPU", "Pokemon Platinum"},
};

static Found found[MAX_FOUND];
static char cardCode[5];
static u32 shownIp;
static int foundCount;
static u8 *buf;
static u8 *old;
static char status[96] = "Waiting for Eff1gy";

static void show(const char *msg);

static Result openSave(u64 id, FS_MediaType media, FS_Archive *archive) {
	u32 path[3] = {media, (u32)id, (u32)(id >> 32)};
	return FSUSER_OpenArchive(archive, ARCHIVE_USER_SAVEDATA, (FS_Path){PATH_BINARY, sizeof(path), path});
}

static int readSave(u64 id, FS_MediaType media, u8 *into, u32 *size) {
	FS_Archive archive;
	Handle file;
	u64 total = 0;
	u32 got = 0;
	if (R_FAILED(openSave(id, media, &archive))) return -1;
	if (R_FAILED(FSUSER_OpenFile(&file, archive, fsMakePath(PATH_ASCII, "/main"), FS_OPEN_READ, 0))) {
		FSUSER_CloseArchive(archive);
		return -1;
	}
	FSFILE_GetSize(file, &total);
	int ok = total > 0 && total <= MAX_SAVE && (!into || R_SUCCEEDED(FSFILE_Read(file, &got, 0, into, (u32)total))) && (!into || got == total);
	FSFILE_Close(file);
	FSUSER_CloseArchive(archive);
	if (!ok) return -1;
	*size = (u32)total;
	return 0;
}

static int writeSave(u64 id, FS_MediaType media, const u8 *data, u32 size) {
	FS_Archive archive;
	Handle file;
	u32 done = 0;
	if (R_FAILED(openSave(id, media, &archive))) return -1;
	if (R_FAILED(FSUSER_OpenFile(&file, archive, fsMakePath(PATH_ASCII, "/main"), FS_OPEN_WRITE, 0))) {
		FSUSER_CloseArchive(archive);
		return -1;
	}
	Result res = FSFILE_Write(file, &done, 0, data, size, FS_WRITE_FLUSH);
	FSFILE_Close(file);
	if (R_SUCCEEDED(res) && done == size) res = FSUSER_ControlArchive(archive, ARCHIVE_ACTION_COMMIT_SAVE_DATA, NULL, 0, NULL, 0);
	FSUSER_CloseArchive(archive);
	return R_SUCCEEDED(res) && done == size ? 0 : -1;
}

static u8 part[0x4000];

// opens the save again and compares it a piece at a time, 1 if it holds exactly these bytes
static int saveIs(u64 id, FS_MediaType media, const u8 *want, u32 size) {
	FS_Archive archive;
	Handle file;
	u64 total = 0;
	int same = 0;
	if (R_FAILED(openSave(id, media, &archive))) return 0;
	if (R_SUCCEEDED(FSUSER_OpenFile(&file, archive, fsMakePath(PATH_ASCII, "/main"), FS_OPEN_READ, 0))) {
		same = R_SUCCEEDED(FSFILE_GetSize(file, &total)) && total == size;
		for (u32 at = 0; same && at < size; at += sizeof(part)) {
			u32 n = size - at < sizeof(part) ? size - at : sizeof(part), got = 0;
			same = R_SUCCEEDED(FSFILE_Read(file, &got, at, part, n)) && got == n && !memcmp(part, want + at, n);
		}
		FSFILE_Close(file);
	}
	FSUSER_CloseArchive(archive);
	return same;
}

static int fileIs(const char *path, const u8 *want, u32 size) {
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

static Result spi(const u8 *cmd, u32 cmdSize, void *in, u32 inSize, const void *out, u32 outSize) {
	u8 opt = pxiDevMakeTransferOption(BAUDRATE_4MHZ, BUSMODE_1BIT);
	u64 wait = pxiDevMakeWaitOperation(WAIT_NONE, DEASSERT_NONE, 0);
	PXIDEV_SPIBuffer head = {(void *)cmd, cmdSize, opt, wait};
	PXIDEV_SPIBuffer w1 = {(void *)out, out ? outSize : 0, opt, wait};
	PXIDEV_SPIBuffer r1 = {in, in ? inSize : 0, opt, wait};
	PXIDEV_SPIBuffer w2 = {NULL, 0, opt, wait};
	PXIDEV_SPIBuffer r2 = {NULL, 0, opt, wait};
	PXIDEV_SPIBuffer foot = {NULL, 0, opt, wait};
	return PXIDEV_SPIMultiWriteRead(&head, &w1, &r1, &w2, &r2, &foot);
}

static int cardRead(u8 *into) {
	for (u32 a = 0; a < DS_SAVE; a += 0x1000) {
		u8 cmd[4] = {0x03, a >> 16, a >> 8, a};
		if (R_FAILED(spi(cmd, 4, into + a, 0x1000, NULL, 0))) return -1;
	}
	return 0;
}

static int cardIdle(u32 ms) {
	for (u32 t = 0; t < ms; t++) {
		u8 cmd = 0x05, sr = 0xff;
		if (R_FAILED(spi(&cmd, 1, &sr, 1, NULL, 0))) return -1;
		if (!(sr & 1)) return 0;
		svcSleepThread(1000000LL);
	}
	return -1;
}

static int cardEnable(void) {
	u8 cmd = 0x06;
	return R_FAILED(spi(&cmd, 1, NULL, 0, NULL, 0)) ? -1 : 0;
}

static u8 chipId[3];

static int cardIsFlash(void) {
	u8 cmd = 0x9F;
	memset(chipId, 0, sizeof(chipId));
	if (R_FAILED(spi(&cmd, 1, chipId, 3, NULL, 0))) return 0;
	// 512 kb flash: chips that report their size as 13, and the sanyo chip in official carts that reports 62 11 00
	return (chipId[0] != 0xff && chipId[0] != 0x00 && chipId[2] == 0x13) || (chipId[0] == 0x62 && chipId[1] == 0x11 && chipId[2] == 0x00);
}

static int cardReadAt(u32 at, u8 *into, u32 size) {
	for (u32 a = 0; a < size; a += 0x1000) {
		u32 addr = at + a;
		u8 cmd[4] = {0x03, addr >> 16, addr >> 8, addr};
		if (R_FAILED(spi(cmd, 4, into + a, 0x1000, NULL, 0))) return -1;
	}
	return 0;
}

static int cardProgram(const u8 *data, u32 s) {
	for (u32 a = s; a < s + DS_SECTOR; a += DS_PAGE) {
		int blank = 1;
		for (u32 i = 0; i < DS_PAGE && blank; i++) blank = data[a + i] == 0xff;
		if (blank) continue;
		u8 program[4] = {0x02, a >> 16, a >> 8, a};
		if (cardEnable() || R_FAILED(spi(program, 4, NULL, 0, data + a, DS_PAGE)) || cardIdle(100)) return -1;
	}
	return 0;
}

// -2 means the chip didn't take the erase on the first sector and that sector is back how it was, so nothing changed.
// every erase gets read back before anything is written over it
static int cardWrite(const u8 *data, const u8 *now) {
	static u8 check[DS_SECTOR];
	int first = 1;
	for (u32 s = 0; s < DS_SAVE; s += DS_SECTOR) {
		if (!memcmp(data + s, now + s, DS_SECTOR)) continue;
		u8 erase[4] = {0xD8, s >> 16, s >> 8, s};
		if (cardEnable() || R_FAILED(spi(erase, 4, NULL, 0, NULL, 0)) || cardIdle(5000)) return -1;
		if (cardReadAt(s, check, DS_SECTOR)) return -1;
		int erased = 1;
		for (u32 i = 0; i < DS_SECTOR && erased; i++) erased = check[i] == 0xff;
		if (!erased) {
			if (!first) return -1;
			// whatever it did blank gets the old bytes back, then the sector has to match what was there
			if (cardProgram(now, s) || cardReadAt(s, check, DS_SECTOR) || memcmp(check, now + s, DS_SECTOR)) return -1;
			return -2;
		}
		first = 0;
		if (cardProgram(data, s)) return -1;
	}
	return 0;
}

static const char *cardGame(void) {
	bool inserted = false;
	FS_CardType type;
	cardCode[0] = 0;
	if (R_FAILED(FSUSER_CardSlotIsInserted(&inserted)) || !inserted) return NULL;
	if (R_FAILED(FSUSER_GetCardType(&type)) || type != CARD_TWL) return NULL;
	u8 *header = malloc(0x3B4);
	if (!header) return NULL;
	const char *name = NULL;
	if (R_SUCCEEDED(FSUSER_GetLegacyRomHeader(MEDIATYPE_GAME_CARD, 0, header))) {
		memcpy(cardCode, header + 0x0C, 4);
		cardCode[4] = 0;
		for (size_t g = 0; g < sizeof(DS_GAMES) / sizeof(DS_GAMES[0]); g++)
			if (!strncmp(cardCode, DS_GAMES[g].prefix, 3)) name = DS_GAMES[g].name;
	}
	free(header);
	return name;
}

static void scan(void) {
	foundCount = 0;
	const char *ds = cardGame();
	if (ds) found[foundCount++] = (Found){0, DS_CARD, ds, DS_SAVE};
	FS_MediaType medias[2] = {MEDIATYPE_SD, MEDIATYPE_GAME_CARD};
	for (int m = 0; m < 2; m++) {
		u32 count = 0, read = 0;
		if (R_FAILED(AM_GetTitleCount(medias[m], &count)) || !count) continue;
		u64 *ids = malloc(count * sizeof(u64));
		if (!ids) continue;
		if (R_SUCCEEDED(AM_GetTitleList(&read, medias[m], count, ids))) {
			for (u32 i = 0; i < read && foundCount < MAX_FOUND; i++) {
				for (size_t g = 0; g < sizeof(GAMES) / sizeof(GAMES[0]); g++) {
					u32 size = 0;
					if (ids[i] != GAMES[g].id || readSave(ids[i], medias[m], NULL, &size)) continue;
					found[foundCount++] = (Found){ids[i], medias[m], GAMES[g].name, size};
				}
			}
		}
		free(ids);
	}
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
		int n = send(sock, p, size > 0x4000 ? 0x4000 : size, 0);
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
		int n = recv(sock, p, size > 0x4000 ? 0x4000 : size, 0);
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

static void reply(int sock, const char *head, const void *data, u32 size) {
	char line[160];
	if (head) {
		snprintf(line, sizeof(line), "ERR %s\n", head);
		sendAll(sock, line, strlen(line));
		return;
	}
	snprintf(line, sizeof(line), "OK %lu\n", (unsigned long)size);
	if (!sendAll(sock, line, strlen(line)) && size) sendAll(sock, data, size);
}

static Found *lookup(const char *hex, int media) {
	if (media == DS_CARD) {
		for (int i = 0; i < foundCount; i++)
			if ((int)found[i].media == DS_CARD && !strcmp(hex, cardCode)) return &found[i];
		return NULL;
	}
	u64 id = strtoull(hex, NULL, 16);
	for (int i = 0; i < foundCount; i++)
		if (found[i].id == id && (int)found[i].media == media) return &found[i];
	return NULL;
}

// 0 once the copy on the sd card reads back the same. nothing older gets replaced, even when the clock went back
static int backup(Found *f, const u8 *data, u32 size) {
	char dir[64], at[160], path[192];
	struct stat st;
	time_t now = time(NULL);
	struct tm *t = gmtime(&now);
	const char *ext = (int)f->media == DS_CARD ? "sav" : "main";
	mkdir("sdmc:/eff1gy", 0777);
	mkdir("sdmc:/eff1gy/backups", 0777);
	if ((int)f->media == DS_CARD) snprintf(dir, sizeof(dir), "sdmc:/eff1gy/backups/%s", cardCode);
	else snprintf(dir, sizeof(dir), "sdmc:/eff1gy/backups/%016llX", (unsigned long long)f->id);
	mkdir(dir, 0777);
	snprintf(at, sizeof(at), "%s/%04d%02d%02d-%02d%02d%02d", dir, t->tm_year + 1900, t->tm_mon + 1, t->tm_mday, t->tm_hour, t->tm_min, t->tm_sec);
	snprintf(path, sizeof(path), "%s.%s", at, ext);
	for (int n = 2; !stat(path, &st); n++) {
		if (n > 99) return -1;
		snprintf(path, sizeof(path), "%s-%d.%s", at, n, ext);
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
	if (R_SUCCEEDED(psInit())) {
		PS_GenerateRandomBytes(&r, sizeof(r));
		psExit();
	}
	if (!r) r = (u32)svcGetSystemTick();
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
static int psReady;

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

static void newNonce(void) {
	u8 seed[16] = {0};
	if (!psReady || R_FAILED(PS_GenerateRandomBytes(seed, sizeof(seed)))) {
		u64 t = svcGetSystemTick();
		for (int i = 0; i < 16; i++) seed[i] ^= (u8)(t >> ((i % 8) * 8)) ^ (u8)rand();
	}
	toHex(seed, sizeof(seed), nonce);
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

static int sameSum(const u8 *data, u32 size, const char *want) {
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

// one request, from the pc on the wifi or a phone over the internet. body is the new save for a PUT
static Reply run(const char *cmd, const u8 *body, u32 bodyLen) {
	char hex[24], sum[72] = {0}, was[72] = {0};
	int media = 0;
	unsigned long size = 0;

	if (!strcmp(cmd, "LIST")) {
		scan();
		char *json = (char *)buf;
		int n = snprintf(json, MAX_SAVE, "[");
		for (int i = 0; i < foundCount; i++)
			if ((int)found[i].media == DS_CARD)
			n += snprintf(json + n, MAX_SAVE - n, "%s{\"id\":\"%s\",\"media\":%d,\"size\":%lu,\"name\":\"%s\"}", i ? "," : "",
				cardCode, DS_CARD, (unsigned long)found[i].size, found[i].name);
		else
			n += snprintf(json + n, MAX_SAVE - n, "%s{\"id\":\"%016llX\",\"media\":%d,\"size\":%lu,\"name\":\"%s\"}", i ? "," : "",
				(unsigned long long)found[i].id, (int)found[i].media, (unsigned long)found[i].size, found[i].name);
		n += snprintf(json + n, MAX_SAVE - n, "]");
		snprintf(status, sizeof(status), "Eff1gy connected, %d save%s", foundCount, foundCount == 1 ? "" : "s");
		return fine(json, n);
	}

	if (sscanf(cmd, "GET %20s %d", hex, &media) == 2) {
		Found *f = lookup(hex, media);
		u32 got = 0;
		if (f && (int)f->media == DS_CARD) {
			if (cardRead(buf)) return nope("can't read the cartridge");
			got = DS_SAVE;
		} else if (!f || readSave(f->id, f->media, buf, &got)) return nope("can't read that save");
		snprintf(status, sizeof(status), "Sent %s to Eff1gy", f->name);
		return fine(buf, got);
	}

	// was is the sum of the save the pc opened, so newer progress or another cartridge doesn't get written over
	if (sscanf(cmd, "PUT %20s %d %lu %64s %64s", hex, &media, &size, sum, was) >= 4) {
		Found *f = lookup(hex, media);
		u32 now = 0;
		if (!f || size == 0 || size > MAX_SAVE) return nope("unknown save");
		if (!body || bodyLen != size || !sameSum(body, size, sum)) return nope("the upload got changed on the way, nothing was written");
		if ((int)f->media == DS_CARD) {
			if (size != DS_SAVE) return nope("that save is the wrong size for this game");
			if (!cardGame() || strcmp(hex, cardCode)) return nope("unknown save");
			if (!cardIsFlash()) {
				// the chip's id goes in the message, so a chip that isn't known yet can be looked at and added
				static char why[120];
				snprintf(why, sizeof(why), "this cartridge has a save chip Eff1gy Link doesn't know (%02X %02X %02X), nothing was written", chipId[0], chipId[1], chipId[2]);
				return nope(why);
			}
			if (cardRead(old)) return nope("can't read the cartridge");
			if (was[0] && !sameSum(old, DS_SAVE, was)) return nope("the save changed since Eff1gy opened it, nothing was written");
			if (backup(f, old, DS_SAVE)) {
				snprintf(status, sizeof(status), "Couldn't back up %s. Nothing was written.", f->name);
				return nope("couldn't back up the save to the SD card, nothing was written");
			}
			show("Writing to the cartridge. Don't take it out.");
			int bad = cardWrite(body, old);
			if (bad == -2) {
				snprintf(status, sizeof(status), "The cartridge didn't take the write. Nothing changed.");
				return nope("this cartridge's save chip didn't take the erase command, so nothing was changed");
			}
			u8 *check = bad ? NULL : malloc(DS_SAVE);
			if (!bad) bad = !check || cardRead(check) || memcmp(check, body, DS_SAVE);
			free(check);
			if (bad) {
				// the old save only counts as back once the chip reads back the same
				u8 *again = malloc(DS_SAVE);
				int lost = !again || cardRead(again) || cardWrite(old, again) || cardRead(again) || memcmp(again, old, DS_SAVE);
				free(again);
				snprintf(status, sizeof(status), lost ? "Cartridge write failed. Backup is on the SD card." : "Cartridge write failed, old save put back.");
				return nope(lost ? "the cartridge write failed, the old save is in sd:/eff1gy/backups" : "the cartridge write failed, the old save was put back");
			}
			snprintf(status, sizeof(status), "Saved %s", f->name);
			return fine(NULL, 0);
		}
		if (readSave(f->id, f->media, old, &now)) return nope("can't read the current save");
		if (now != size) return nope("that save is the wrong size for this game");
		if (was[0] && !sameSum(old, now, was)) return nope("the save changed since Eff1gy opened it, nothing was written");
		if (backup(f, old, now)) {
			snprintf(status, sizeof(status), "Couldn't back up %s. Nothing was written.", f->name);
			return nope("couldn't back up the save to the SD card, nothing was written");
		}
		if (writeSave(f->id, f->media, body, size) || !saveIs(f->id, f->media, body, size)) {
			int back = saveIs(f->id, f->media, old, now) || (!writeSave(f->id, f->media, old, now) && saveIs(f->id, f->media, old, now));
			snprintf(status, sizeof(status), back ? "Couldn't write %s, old save put back." : "%s didn't check out. Backup is on the SD card.", f->name);
			return nope(back ? "couldn't write the save, the old one was put back" : "the save didn't check out after writing, the old one is in sd:/eff1gy/backups");
		}
		snprintf(status, sizeof(status), "Saved %s", f->name);
		return fine(NULL, 0);
	}

	return nope("unknown request");
}

static void handle(int sock) {
	char line[300], hex[24], sum[72];
	int media = 0;
	unsigned long size = 0;
	newNonce();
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
	if (sscanf(cmd, "PUT %20s %d %lu %64s", hex, &media, &size, sum) == 4) {
		if (!lookup(hex, media) || size == 0 || size > MAX_SAVE) return reply(sock, "unknown save", NULL, 0);
		if (recvAll(sock, buf, size)) return;
		r = run(cmd, buf, size);
	} else r = run(cmd, NULL, 0);
	reply(sock, r.err, r.data, r.size);
}

// internet mode. y turns it on with a new code, a phone has to be allowed with a before it can do anything
static Remote remote;
static Thread worker;
static int remoteOn, allowed, asking;
static u64 askedAt;

static void randomBytes(void *out, size_t size) {
	if (psReady && R_SUCCEEDED(PS_GenerateRandomBytes(out, size))) return;
	u8 *p = out;
	u64 t = svcGetSystemTick();
	for (size_t i = 0; i < size; i++) p[i] = (u8)(t >> ((i % 8) * 8)) ^ (u8)rand();
}

static void work(void *arg) {
	remoteRun(arg);
}

// the qr code goes on the bottom screen, big enough for a phone camera from a little way off
static void drawQr(const char *text) {
	u16 w, h;
	u8 *fb = gfxGetFramebuffer(GFX_BOTTOM, GFX_LEFT, &w, &h);
	memset(fb, text ? 0xFF : 0x00, w * h * 3);
	static u8 m[QR_MAX * QR_MAX];
	int n = text ? qrMake(text, m) : 0;
	if (n) {
		int scale = 240 / (n + 8), px = n * scale, ox = (320 - px) / 2, oy = (240 - px) / 2;
		for (int y = 0; y < px; y++)
			for (int x = 0; x < px; x++)
				if (m[(y / scale) * n + x / scale]) {
					u8 *p = fb + ((ox + x) * 240 + (239 - (oy + y))) * 3;
					p[0] = p[1] = p[2] = 0;
				}
	}
	gfxFlushBuffers();
	gfxSwapBuffers();
}

static void remoteToggle(void) {
	if (remoteOn) {
		__atomic_store_n(&remote.state, REMOTE_STOP, __ATOMIC_SEQ_CST);
		threadJoin(worker, U64_MAX);
		threadFree(worker);
		remoteFree(&remote);
		remoteOn = allowed = asking = 0;
		drawQr(NULL);
		return;
	}
	if (!remoteSetup(&remote, "3DS", randomBytes)) {
		snprintf(status, sizeof(status), "Not enough memory for internet mode");
		return;
	}
	s32 prio = 0x30;
	svcGetThreadPriority(&prio, CUR_THREAD_HANDLE);
	worker = threadCreate(work, &remote, 256 * 1024, prio + 1, -2, false);
	if (!worker) {
		remoteFree(&remote);
		snprintf(status, sizeof(status), "Couldn't start internet mode");
		return;
	}
	remoteOn = 1;
	char url[96];
	snprintf(url, sizeof(url), REMOTE_URL "%s", remote.code);
	drawQr(url);
}

static void serveRemote(int allow) {
	u64 seq;
	char cmd[320];
	const u8 *body;
	u32 len;
	if (remoteRequest(&remote, &seq, cmd, sizeof(cmd), &body, &len)) return;
	if (!allow) return remoteAnswer(&remote, seq, "the 3DS said no", NULL, 0);
	Reply r = run(cmd, body, len);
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
	int k = snprintf(out, sizeof(out), "{\"app\":\"eff1gy-link\",\"v\":2,\"console\":\"3DS\",\"port\":%d}", TCP_PORT);
	sendto(udp, out, k, 0, (struct sockaddr *)&from, len);
}

static void draw(u32 ip);

static void show(const char *msg) {
	snprintf(status, sizeof(status), "%s", msg);
	draw(shownIp);
}

static void draw(u32 ip) {
	consoleClear();
	printf("\x1b[1;1HEff1gy Link\n\n");
	if (!ip) {
		printf("Not connected to Wi-Fi\n");
	} else {
		struct in_addr a = {ip};
		printf("This 3DS: %s\n", inet_ntoa(a));
		printf("Code: %s\n\n", code);
		if (remoteOn) {
			printf("Internet code:\n");
			printf("  \x1b[1m%.4s-%.4s\x1b[0m\n", remote.code, remote.code + 4);
			printf("%s\n\n", remote.note);
		} else printf("Y: internet mode on\n\n");
	}
	printf("Saves:\n");
	if (!foundCount) printf("  none found\n");
	for (int i = 0; i < foundCount; i++)
		printf("  %s%s\n", found[i].name, (int)found[i].media == DS_CARD ? " (DS card)" : found[i].media == MEDIATYPE_GAME_CARD ? " (card)" : "");
	printf("\n%s\n", status);
	if (asking) printf("\n\x1b[1mLet a phone or browser in?\nA: yes   B: no\x1b[0m\n");
	printf("\x1b[29;1HSTART: exit%s", remoteOn ? "   Y: internet mode off" : "");
}

static int nonblocking(int sock) {
	return fcntl(sock, F_SETFL, fcntl(sock, F_GETFL, 0) | O_NONBLOCK);
}

int main(void) {
	gfxInitDefault();
	consoleInit(GFX_TOP, NULL);
	amInit();
	pxiDevInit();
	psReady = R_SUCCEEDED(psInit());
	srand((unsigned)svcGetSystemTick());
	buf = malloc(MAX_SAVE);
	old = malloc(MAX_SAVE);
	u32 *socBuf = memalign(0x1000, SOC_SIZE);
	int net = socBuf && R_SUCCEEDED(socInit(socBuf, SOC_SIZE));
	u32 ip = net ? gethostid() : 0;
	if (ip == 0x7F000001 || ip == 0x0100007F) ip = 0;
	shownIp = ip;
	// mbedtls gets its randomness from the ssl service, so that has to be open before any https happens
	int ssl = net && R_SUCCEEDED(sslcInit(0));
	if (net) curl_global_init(CURL_GLOBAL_DEFAULT);
	gfxSetDoubleBuffering(GFX_BOTTOM, false);
	drawQr(NULL);
	int tcp = -1, udp = -1;

	if (net && ip) {
		struct sockaddr_in addr = {0};
		addr.sin_family = AF_INET;
		addr.sin_addr.s_addr = INADDR_ANY;
		tcp = socket(AF_INET, SOCK_STREAM, IPPROTO_IP);
		addr.sin_port = htons(TCP_PORT);
		if (tcp < 0 || bind(tcp, (struct sockaddr *)&addr, sizeof(addr)) || listen(tcp, 2)) strcpy(status, "Couldn't open a connection");
		else nonblocking(tcp);
		udp = socket(AF_INET, SOCK_DGRAM, 0);
		addr.sin_port = htons(UDP_PORT);
		if (udp >= 0 && !bind(udp, (struct sockaddr *)&addr, sizeof(addr))) nonblocking(udp);
	}

	loadCode();
	scan();
	char shown[96] = "", shownNote[96] = "";
	int lastCount = -1, lastAsking = 0, lastOn = 0;
	while (aptMainLoop()) {
		hidScanInput();
		u32 down = hidKeysDown();
		if (down & KEY_START) break;
		if ((down & KEY_Y) && net && ip && ssl && !asking) remoteToggle();
		if (remoteOn && !asking && __atomic_load_n(&remote.state, __ATOMIC_SEQ_CST) == REMOTE_ASKED) {
			if (allowed) serveRemote(1);
			else {
				asking = 1;
				askedAt = osGetTime();
			}
		}
		if (asking && ((down & (KEY_A | KEY_B)) || osGetTime() - askedAt > 60000)) {
			asking = 0;
			allowed = (down & KEY_A) != 0;
			if (!allowed) snprintf(status, sizeof(status), "Said no to a phone or browser");
			serveRemote(allowed);
		}
		if (udp >= 0) answerFind(udp);
		if (tcp >= 0) {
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
			strcpy(shown, status);
			if (remoteOn) strcpy(shownNote, remote.note);
			lastCount = foundCount;
			lastAsking = asking;
			lastOn = remoteOn;
		}
		gspWaitForVBlank();
	}

	if (remoteOn) remoteToggle();
	if (tcp >= 0) close(tcp);
	if (udp >= 0) close(udp);
	if (net) {
		curl_global_cleanup();
		socExit();
	}
	if (ssl) sslcExit();
	free(socBuf);
	free(buf);
	free(old);
	pxiDevExit();
	if (psReady) psExit();
	amExit();
	gfxExit();
	return 0;
}
