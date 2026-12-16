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
typedef struct { struct { struct { char name[0x200]; char author[0x100]; } lang[16]; } nacp; } NsApplicationControlData;
typedef struct { int x; } PadState;
typedef struct { int x; } Thread;
typedef void (*ThreadFunc)(void *);
enum { NsApplicationControlSource_Storage, FsSaveDataSpaceId_User, FsSaveDataType_Account, AccountServiceType_Application, AccountServiceType_System, NifmServiceType_User, HidNpadStyleSet_NpadStandard };
enum { HidNpadButton_A = 1, HidNpadButton_B = 2, HidNpadButton_Y = 8, HidNpadButton_Plus = 1024 };

extern int stubSaves, stubReadOnly, stubHome;
static inline Result nsInitialize(void) { return 0; }
static inline void nsExit(void) {}
static inline Result nsGetApplicationControlData(int s, u64 app, NsApplicationControlData *c, size_t n, u64 *got) {
	(void)s, (void)n, (void)got;
	memset(c, 0, sizeof(*c));
	snprintf(c->nacp.lang[0].name, 64, app & 0x2000 ? "Pok\xC3\xA9mon Legends: Arceus" : "Pok\xC3\xA9mon Scarlet");
	return 0;
}
static inline Result accountInitialize(int t) { (void)t; return 0; }
static inline void accountExit(void) {}
static inline Result accountGetProfile(AccountProfile *p, AccountUid u) { (void)p, (void)u; return 0; }
static inline Result accountProfileGet(AccountProfile *p, void *d, AccountProfileBase *b) { (void)p, (void)d; snprintf(b->nickname, 32, "Topper"); return 0; }
static inline void accountProfileClose(AccountProfile *p) { (void)p; }
static inline Result fsOpenSaveDataInfoReader(FsSaveDataInfoReader *r, int s) { (void)s; r->at = 0; return 0; }
static inline Result fsSaveDataInfoReaderRead(FsSaveDataInfoReader *r, FsSaveDataInfo *i, size_t n, s64 *total) {
	(void)n;
	*total = r->at < stubSaves;
	i->save_data_type = FsSaveDataType_Account;
	i->application_id = 0x0100A3D008C5C000ULL + (u64)(r->at & 1) * 0x2000;
	if (r->at == stubHome) i->application_id = 0x010015F008C54000ULL;
	i->uid.uid[0] = 0x1111, i->uid.uid[1] = 0x2222 + r->at / 2;
	r->at++;
	return 0;
}
static inline void fsSaveDataInfoReaderClose(FsSaveDataInfoReader *r) { (void)r; }
static inline Result fsdevMountSaveData(const char *n, u64 a, AccountUid u) { (void)n, (void)a, (void)u; return 0; }
static inline int fsdevUnmountDevice(const char *n) { (void)n; return 0; }
static inline Result fsdevCommitDevice(const char *n) { (void)n; return stubReadOnly; }
static inline void svcSleepThread(long long ns) { usleep(ns / 1000); }
static inline void randomGet(void *b, size_t n) { memset(b, 7, n); }
static inline Result threadCreate(Thread *t, ThreadFunc f, void *a, void *s, size_t n, int p, int c) { (void)t, (void)f, (void)a, (void)s, (void)n, (void)p, (void)c; return 0; }
static inline Result threadStart(Thread *t) { (void)t; return 0; }
static inline Result threadWaitForExit(Thread *t) { (void)t; return 0; }
static inline Result threadClose(Thread *t) { (void)t; return 0; }
static inline Result appletSetMediaPlaybackState(bool b) { (void)b; return 0; }
static inline bool appletMainLoop(void) { return false; }
static inline void padConfigureInput(int n, int s) { (void)n, (void)s; }
static inline void padInitializeDefault(PadState *p) { (void)p; }
static inline void padUpdate(PadState *p) { (void)p; }
static inline u64 padGetButtonsDown(PadState *p) { (void)p; return 0; }
static inline void *consoleInit(void *c) { return c; }
static inline void consoleClear(void) { printf("\x1b[2J\x1b[1;1H"); }
static inline void consoleUpdate(void *c) { (void)c; fflush(stdout); }
static inline void consoleExit(void *c) { (void)c; }
static inline Result socketInitializeDefault(void) { return 0; }
static inline void socketExit(void) {}
static inline Result nifmInitialize(int t) { (void)t; return 0; }
static inline void nifmExit(void) {}
static inline Result nifmGetCurrentIpAddress(u32 *ip) { *ip = 0x2A01A8C0; return 0; }
