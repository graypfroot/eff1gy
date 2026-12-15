#pragma once
#include <unistd.h>
static inline void svcSleepThread(long long ns) { usleep(ns / 1000); }
