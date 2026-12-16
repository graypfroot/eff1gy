#pragma once
#include <stddef.h>
#include <stdint.h>

// a game's 256x256 jpeg icon as px*px rgba. 0 if it isn't one
int decodeIcon(const uint8_t *jpg, size_t size, uint8_t *rgba, int px);
void systemExit(void);
