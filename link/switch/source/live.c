#include <switch.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "auth.h"
#include "live.h"

// dmnt:cht is atmosphere's cheat service, it can read and write the game while it sits suspended behind the album
typedef struct {
	u64 base, size;
} Extent;

typedef struct {
	u64 pid, title;
	Extent nso, heap, alias, space;
	u8 build[0x20];
} Meta;

typedef struct {
	u64 addr;
	u32 count;
} Run;

#define CHUNK (4 * 1024 * 1024)
#define MAX_RUNS 8
#define MAX_SLOT 0x200

static Service cht;
static Run runs[MAX_RUNS];
static int runCount;
static u32 runStride, runEnd;
static u8 *chunk;
static u64 skipTo;

static Result chtOpen(void) {
	if (serviceIsActive(&cht)) return 0;
	return smGetService(&cht, "dmnt:cht");
}

static Result chtMeta(Meta *m) {
	return serviceDispatchOut(&cht, 65002, *m);
}

static Result chtRead(u64 addr, void *out, u64 size) {
	const struct { u64 addr, size; } in = {addr, size};
	return serviceDispatchIn(&cht, 65102, in, .buffer_attrs = {SfBufferAttr_HipcMapAlias | SfBufferAttr_Out}, .buffers = {{out, size}});
}

static Result chtWrite(u64 addr, const void *data, u64 size) {
	const struct { u64 addr, size; } in = {addr, size};
	return serviceDispatchIn(&cht, 65103, in, .buffer_attrs = {SfBufferAttr_HipcMapAlias | SfBufferAttr_In}, .buffers = {{data, size}});
}

static Result chtQuery(u64 addr, MemoryInfo *out) {
	return serviceDispatchInOut(&cht, 65104, addr, *out);
}

static Result attach(Meta *m) {
	Result rc = chtOpen();
	if (R_FAILED(rc)) return rc;
	u8 has = 0;
	if (R_FAILED(serviceDispatchOut(&cht, 65000, has)) || !has) {
		rc = serviceDispatch(&cht, 65003);
		if (R_FAILED(rc)) return rc;
	}
	return chtMeta(m);
}

void liveExit(void) {
	if (serviceIsActive(&cht)) serviceClose(&cht);
	free(chunk);
	chunk = NULL;
	runCount = 0;
}

int liveGame(u64 *title) {
	Meta m;
	if (R_FAILED(attach(&m)) || !m.title) return -1;
	*title = m.title;
	return 0;
}

// gen 6 and up all xor the data with the same lcg and sum it into the checksum at 6, so this works for every switch game
static int valid(const u8 *p, u32 end) {
	u16 sanity, sum, want;
	u32 seed;
	memcpy(&seed, p, 4);
	memcpy(&sanity, p + 4, 2);
	memcpy(&want, p + 6, 2);
	if (sanity) return 0;
	sum = 0;
	for (u32 i = 8; i < end; i += 2) {
		u16 w;
		memcpy(&w, p + i, 2);
		seed = seed * 0x41C64E6D + 0x6073;
		sum += w ^ (u16)(seed >> 16);
	}
	return sum == want;
}

static int slotAt(u64 addr, u8 *slot) {
	return R_SUCCEEDED(chtRead(addr, slot, runStride)) && valid(slot, runEnd);
}

static void extend(u64 seed, u32 min) {
	u8 slot[MAX_SLOT];
	u64 a = seed, b = seed;
	while (a >= runStride && slotAt(a - runStride, slot)) a -= runStride;
	while ((b - a) / runStride < 8192 && slotAt(b, slot)) b += runStride;
	skipTo = b;
	u32 count = (u32)((b - a) / runStride);
	if (count < min || runCount >= MAX_RUNS) return;
	for (int i = 0; i < runCount; i++) if (runs[i].addr == a) return;
	runs[runCount++] = (Run){a, count};
}

static int quick(const u8 *p, u32 stride) {
	for (int k = 0; k < 3; k++) {
		const u8 *s = p + k * stride;
		if (s[4] | s[5]) return 0;
		u64 head;
		memcpy(&head, s + 8, 8);
		if (!head) return 0;
	}
	return 1;
}

static void scanRegion(u64 base, u64 size, u32 min) {
	u64 overlap = runStride * 3;
	if (size < overlap) return;
	for (u64 off = 0; off + overlap <= size; off += CHUNK - overlap) {
		u64 len = size - off < CHUNK ? size - off : CHUNK;
		if (R_FAILED(chtRead(base + off, chunk, len))) continue;
		for (u64 i = 0; i + overlap <= len; i += 4) {
			u64 addr = base + off + i;
			if (addr < skipTo || !quick(chunk + i, runStride)) continue;
			if (valid(chunk + i, runEnd) && valid(chunk + i + runStride, runEnd) && valid(chunk + i + 2 * runStride, runEnd)) extend(addr, min);
		}
		if (len < CHUNK) break;
	}
}

int liveScan(u32 stride, u32 end, u32 min, char *json, int max) {
	Meta m;
	if (stride < 0x100 || stride > MAX_SLOT || end > stride || end < 0x100 || (stride & 3) || (end & 1)) return -1;
	if (R_FAILED(attach(&m))) return -1;
	if (!chunk && !(chunk = malloc(CHUNK))) return -2;
	runCount = 0;
	runStride = stride;
	runEnd = end;
	skipTo = 0;
	Extent where[] = {m.heap, m.alias};
	for (int w = 0; w < 2; w++) {
		u64 at = where[w].base, stop = where[w].base + where[w].size;
		MemoryInfo mi;
		while (at < stop && R_SUCCEEDED(chtQuery(at, &mi)) && mi.size) {
			u64 from = mi.addr < at ? at : mi.addr, to = mi.addr + mi.size > stop ? stop : mi.addr + mi.size;
			if ((mi.perm & Perm_Rw) == Perm_Rw && mi.type != MemType_Unmapped && to > from) scanRegion(from, to - from, min);
			at = mi.addr + mi.size;
		}
	}
	int n = snprintf(json, max, "[");
	for (int i = 0; i < runCount; i++) n += snprintf(json + n, max - n, "%s{\"addr\":\"%lX\",\"count\":%u}", i ? "," : "", runs[i].addr, runs[i].count);
	snprintf(json + n, max - n, "]");
	return runCount;
}

// only the box runs the scan found can be touched, and only whole slots
static Run *inside(u64 addr, u64 size) {
	if (!runStride || !size) return NULL;
	for (int i = 0; i < runCount; i++) {
		Run *r = &runs[i];
		u64 end = r->addr + (u64)r->count * runStride;
		if (addr >= r->addr && addr + size <= end && (addr - r->addr) % runStride == 0) return r;
	}
	return NULL;
}

int liveRead(u64 addr, u64 size, u8 *out) {
	if (!inside(addr, size)) return -1;
	return R_SUCCEEDED(chtRead(addr, out, size)) ? 0 : -1;
}

static int sameSum(const u8 *data, u64 size, const char *want) {
	u8 sum[32];
	char hex[65];
	sha256(data, size, sum);
	toHex(sum, 32, hex);
	return strlen(want) == 64 && sameHex(hex, want, 64);
}

// was is the sum of what should be there now. it gets checked with the game paused, so nothing moves in between
int liveWrite(u64 addr, const u8 *data, u64 size, const char *was, u8 *check) {
	if (!inside(addr, size) || size % runStride) return -1;
	for (u64 o = 0; o < size; o += runStride) if (!valid(data + o, runEnd)) return -2;
	serviceDispatch(&cht, 65004);
	int rc = 0;
	if (was && R_FAILED(chtRead(addr, check, size))) rc = -1;
	else if (was && !sameSum(check, size, was)) rc = -4;
	else if (R_FAILED(chtWrite(addr, data, size))) rc = -1;
	serviceDispatch(&cht, 65005);
	if (rc) return rc;
	if (R_FAILED(chtRead(addr, check, size)) || memcmp(check, data, size)) return -3;
	return 0;
}
