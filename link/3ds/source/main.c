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

#define TCP_PORT 48230
#define UDP_PORT 48231
#define SOC_SIZE 0x100000
#define MAX_SAVE (2 * 1024 * 1024)
#define MAX_FOUND 16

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

static Found found[MAX_FOUND];
static int foundCount;
static u8 *buf;
static u8 *old;
static char status[96] = "Waiting for Eff1gy";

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

static void scan(void) {
	foundCount = 0;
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

static int sendAll(int sock, const void *data, u32 size) {
	const u8 *p = data;
	while (size) {
		int n = send(sock, p, size > 0x4000 ? 0x4000 : size, 0);
		if (n <= 0) return -1;
		p += n;
		size -= n;
	}
	return 0;
}

static int recvAll(int sock, void *data, u32 size) {
	u8 *p = data;
	while (size) {
		int n = recv(sock, p, size > 0x4000 ? 0x4000 : size, 0);
		if (n <= 0) return -1;
		p += n;
		size -= n;
	}
	return 0;
}

static int recvLine(int sock, char *line, int max) {
	int n = 0;
	while (n < max - 1) {
		char c;
		if (recv(sock, &c, 1, 0) != 1) return -1;
		if (c == '\n') break;
		line[n++] = c;
	}
	line[n] = 0;
	return n;
}

static void reply(int sock, const char *head, const void *data, u32 size) {
	char line[64];
	if (head) {
		snprintf(line, sizeof(line), "ERR %s\n", head);
		sendAll(sock, line, strlen(line));
		return;
	}
	snprintf(line, sizeof(line), "OK %lu\n", (unsigned long)size);
	if (!sendAll(sock, line, strlen(line)) && size) sendAll(sock, data, size);
}

static Found *lookup(const char *hex, int media) {
	u64 id = strtoull(hex, NULL, 16);
	for (int i = 0; i < foundCount; i++)
		if (found[i].id == id && (int)found[i].media == media) return &found[i];
	return NULL;
}

static void backup(Found *f, const u8 *data, u32 size) {
	char dir[64], path[128];
	time_t now = time(NULL);
	struct tm *t = gmtime(&now);
	mkdir("sdmc:/eff1gy", 0777);
	mkdir("sdmc:/eff1gy/backups", 0777);
	snprintf(dir, sizeof(dir), "sdmc:/eff1gy/backups/%016llX", (unsigned long long)f->id);
	mkdir(dir, 0777);
	snprintf(path, sizeof(path), "%s/%04d%02d%02d-%02d%02d%02d.main", dir, t->tm_year + 1900, t->tm_mon + 1, t->tm_mday, t->tm_hour, t->tm_min, t->tm_sec);
	FILE *out = fopen(path, "wb");
	if (!out) return;
	fwrite(data, 1, size, out);
	fclose(out);
}

static void handle(int sock) {
	char line[128], hex[24];
	int media = 0;
	unsigned long size = 0;
	if (recvLine(sock, line, sizeof(line)) < 0) return;

	if (!strcmp(line, "LIST")) {
		scan();
		char *json = (char *)buf;
		int n = snprintf(json, MAX_SAVE, "[");
		for (int i = 0; i < foundCount; i++)
			n += snprintf(json + n, MAX_SAVE - n, "%s{\"id\":\"%016llX\",\"media\":%d,\"size\":%lu,\"name\":\"%s\"}", i ? "," : "",
				(unsigned long long)found[i].id, (int)found[i].media, (unsigned long)found[i].size, found[i].name);
		n += snprintf(json + n, MAX_SAVE - n, "]");
		reply(sock, NULL, json, n);
		snprintf(status, sizeof(status), "Eff1gy connected, %d save%s", foundCount, foundCount == 1 ? "" : "s");
		return;
	}

	if (sscanf(line, "GET %20s %d", hex, &media) == 2) {
		Found *f = lookup(hex, media);
		u32 got = 0;
		if (!f || readSave(f->id, f->media, buf, &got)) return reply(sock, "can't read that save", NULL, 0);
		reply(sock, NULL, buf, got);
		snprintf(status, sizeof(status), "Sent %s to Eff1gy", f->name);
		return;
	}

	if (sscanf(line, "PUT %20s %d %lu", hex, &media, &size) == 3) {
		Found *f = lookup(hex, media);
		u32 now = 0;
		if (!f || size == 0 || size > MAX_SAVE) return reply(sock, "unknown save", NULL, 0);
		if (recvAll(sock, buf, size)) return;
		if (readSave(f->id, f->media, old, &now)) return reply(sock, "can't read the current save", NULL, 0);
		if (now != size) return reply(sock, "that save is the wrong size for this game", NULL, 0);
		backup(f, old, now);
		if (writeSave(f->id, f->media, buf, size)) return reply(sock, "couldn't write the save", NULL, 0);
		reply(sock, NULL, NULL, 0);
		snprintf(status, sizeof(status), "Saved %s. Old save backed up.", f->name);
		return;
	}

	reply(sock, "unknown request", NULL, 0);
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
	int k = snprintf(out, sizeof(out), "{\"app\":\"eff1gy-link\",\"v\":1,\"console\":\"3DS\",\"port\":%d}", TCP_PORT);
	sendto(udp, out, k, 0, (struct sockaddr *)&from, len);
}

static void draw(u32 ip) {
	consoleClear();
	printf("\x1b[1;1HEff1gy Link\n\n");
	if (!ip) {
		printf("Connect this 3DS to Wi-Fi,\nthen open Eff1gy Link again.\n");
	} else {
		struct in_addr a = {ip};
		printf("Open Eff1gy on your PC, it finds\nthis 3DS on its own.\n\n");
		printf("This 3DS: %s\n\n", inet_ntoa(a));
	}
	printf("Saves:\n");
	if (!foundCount) printf("  none found\n");
	for (int i = 0; i < foundCount; i++) printf("  %s%s\n", found[i].name, found[i].media == MEDIATYPE_GAME_CARD ? " (card)" : "");
	printf("\n%s\n", status);
	printf("\x1b[29;1HSTART: exit");
}

static int nonblocking(int sock) {
	return fcntl(sock, F_SETFL, fcntl(sock, F_GETFL, 0) | O_NONBLOCK);
}

int main(void) {
	gfxInitDefault();
	consoleInit(GFX_TOP, NULL);
	amInit();
	buf = malloc(MAX_SAVE);
	old = malloc(MAX_SAVE);
	u32 *socBuf = memalign(0x1000, SOC_SIZE);
	int net = socBuf && R_SUCCEEDED(socInit(socBuf, SOC_SIZE));
	u32 ip = net ? gethostid() : 0;
	if (ip == 0x7F000001 || ip == 0x0100007F) ip = 0;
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

	scan();
	char shown[96] = "";
	int lastCount = -1;
	while (aptMainLoop()) {
		hidScanInput();
		if (hidKeysDown() & KEY_START) break;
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
		if (strcmp(shown, status) || lastCount != foundCount) {
			draw(ip);
			strcpy(shown, status);
			lastCount = foundCount;
		}
		gspWaitForVBlank();
	}

	if (tcp >= 0) close(tcp);
	if (udp >= 0) close(udp);
	if (net) socExit();
	free(socBuf);
	free(buf);
	free(old);
	amExit();
	gfxExit();
	return 0;
}
