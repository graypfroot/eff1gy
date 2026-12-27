#pragma once
#include <switch.h>

int liveGame(u64 *title);
int liveScan(u32 stride, u32 end, u32 min, char *json, int max);
int liveRead(u64 addr, u64 size, u8 *out);
int liveWrite(u64 addr, const u8 *data, u64 size, const char *was, u8 *check);
void liveExit(void);
