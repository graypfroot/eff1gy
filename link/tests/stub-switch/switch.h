#pragma once
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include <strings.h>
#include <unistd.h>

// just enough of libnx to run link's own code on a pc. save:/ and sdmc:/ are folders with those names
typedef uint8_t u8; typedef uint16_t u16; typedef uint32_t u32; typedef uint64_t u64; typedef int64_t s64; typedef int32_t s32;
typedef u32 Result;
#define R_FAILED(r) ((r) != 0)
#define R_SUCCEEDED(r) ((r) == 0)
typedef struct { u64 uid[2]; } AccountUid;
typedef struct { int x; } AccountProfile;
typedef struct { char nickname[0x20]; } AccountProfileBase;
typedef struct { int at; } FsSaveDataInfoReader;
typedef struct { int save_data_type; u64 application_id; AccountUid uid; } FsSaveDataInfo;
typedef struct { struct { struct { char name[0x200]; char author[0x100]; } lang[16]; } nacp; u8 icon[0x20000]; } NsApplicationControlData;
typedef struct { int x; } Framebuffer;
#define PIXEL_FORMAT_RGBA_8888 1
typedef struct { int x; } PadState;
typedef struct { int x; } Thread;
typedef void (*ThreadFunc)(void *);
enum { NsApplicationControlSource_Storage, FsSaveDataSpaceId_User, FsSaveDataType_Account, AccountServiceType_Application, AccountServiceType_System, NifmServiceType_User, HidNpadStyleSet_NpadStandard };
enum { HidNpadButton_A = 1, HidNpadButton_B = 2, HidNpadButton_X = 4, HidNpadButton_Y = 8, HidNpadButton_Plus = 1024, HidNpadButton_AnyLeft = 2048, HidNpadButton_AnyRight = 4096 };

extern int stubSaves, stubReadOnly, stubHome;
typedef struct { u64 app; const char *name, *user; } StubSave;
extern const StubSave *stubList;
static inline Result nsInitialize(void) { return 0; }
static inline void nsExit(void) {}
static inline Result nsGetApplicationControlData(int s, u64 app, NsApplicationControlData *c, size_t n, u64 *got) {
	(void)s, (void)n;
	memset(c, 0, sizeof(*c));
	const char *name = app & 0x2000 ? "Pok\xC3\xA9mon Legends: Arceus" : "Pok\xC3\xA9mon Scarlet";
	for (int i = 0; stubList && i < stubSaves; i++)
		if (stubList[i].app == app) name = stubList[i].name;
	snprintf(c->nacp.lang[0].name, 0x200, "%s", name);
	memcpy(c->icon, &app, 8);
	*got = sizeof(c->nacp) + 8;
	return 0;
}
static inline Result accountInitialize(int t) { (void)t; return 0; }
static inline void accountExit(void) {}
static inline Result accountGetProfile(AccountProfile *p, AccountUid u) { p->x = (int)u.uid[1]; return 0; }
static inline Result accountProfileGet(AccountProfile *p, void *d, AccountProfileBase *b) { (void)d; snprintf(b->nickname, 32, "%s", stubList ? stubList[p->x].user : "Topper"); return 0; }
static inline void accountProfileClose(AccountProfile *p) { (void)p; }
static inline Result fsOpenSaveDataInfoReader(FsSaveDataInfoReader *r, int s) { (void)s; r->at = 0; return 0; }
static inline Result fsSaveDataInfoReaderRead(FsSaveDataInfoReader *r, FsSaveDataInfo *i, size_t n, s64 *total) {
	(void)n;
	*total = r->at < stubSaves;
	i->save_data_type = FsSaveDataType_Account;
	i->application_id = 0x0100A3D008C5C000ULL + (u64)(r->at & 1) * 0x2000;
	if (r->at == stubHome) i->application_id = 0x010015F008C54000ULL;
	i->uid.uid[0] = 0x1111, i->uid.uid[1] = 0x2222 + r->at / 2;
	if (stubList && r->at < stubSaves) i->application_id = stubList[r->at].app, i->uid.uid[1] = r->at;
	r->at++;
	return 0;
}
static inline void fsSaveDataInfoReaderClose(FsSaveDataInfoReader *r) { (void)r; }
static inline Result fsdevMountSaveData(const char *n, u64 a, AccountUid u) { (void)n, (void)a, (void)u; return 0; }
static inline int fsdevUnmountDevice(const char *n) { (void)n; return 0; }
static inline Result fsdevCommitDevice(const char *n) { (void)n; return stubReadOnly; }
static inline void svcSleepThread(long long ns) { usleep(ns / 1000); }
extern char stubNext[600];
static inline bool envHasNextLoad(void) { return true; }
static inline Result envSetNextLoad(const char *path, const char *argv) { snprintf(stubNext, sizeof(stubNext), "%s|%s", path, argv); return 0; }
static inline void randomGet(void *b, size_t n) { memset(b, 7, n); }
static inline Result threadCreate(Thread *t, ThreadFunc f, void *a, void *s, size_t n, int p, int c) { (void)t, (void)f, (void)a, (void)s, (void)n, (void)p, (void)c; return 0; }
typedef int Mutex;
static inline void mutexLock(Mutex *m) { (void)m; }
static inline void mutexUnlock(Mutex *m) { (void)m; }
static inline u64 armGetSystemTick(void) { return 0; }
static inline u64 armTicksToNs(u64 t) { return t; }
static inline Result nwindowSetSwapInterval(void *w, u32 n) { (void)w, (void)n; return 0; }
static inline Result threadStart(Thread *t) { (void)t; return 0; }
static inline Result threadWaitForExit(Thread *t) { (void)t; return 0; }
static inline Result threadClose(Thread *t) { (void)t; return 0; }
static inline Result appletSetMediaPlaybackState(bool b) { (void)b; return 0; }
static inline bool appletMainLoop(void) { return false; }
static inline void padConfigureInput(int n, int s) { (void)n, (void)s; }
static inline void padInitializeDefault(PadState *p) { (void)p; }
static inline void padUpdate(PadState *p) { (void)p; }
static inline u64 padGetButtonsDown(PadState *p) { (void)p; return 0; }
static inline void *nwindowGetDefault(void) { return NULL; }
static inline Result framebufferCreate(Framebuffer *f, void *w, u32 a, u32 b, u32 c, u32 d) { (void)f, (void)w, (void)a, (void)b, (void)c, (void)d; return 1; }
static inline Result framebufferMakeLinear(Framebuffer *f) { (void)f; return 0; }
static inline void *framebufferBegin(Framebuffer *f, u32 *s) { (void)f, (void)s; return NULL; }
static inline void framebufferEnd(Framebuffer *f) { (void)f; }
static inline void framebufferClose(Framebuffer *f) { (void)f; }
static inline Result socketInitializeDefault(void) { return 0; }
static inline void socketExit(void) {}
static inline Result nifmInitialize(int t) { (void)t; return 0; }
static inline void nifmExit(void) {}
static inline Result nifmGetCurrentIpAddress(u32 *ip) { *ip = 0x2A01A8C0; return 0; }
