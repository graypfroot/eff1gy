#pragma once
#include <stddef.h>
#include <stdint.h>

// the slow ribbon behind everything. draws it for this moment (in seconds), puts layer on top and writes the result to out.
// layer is SCREEN_W * SCREEN_H rgba with the alpha already multiplied in, stride is how many bytes a row of out takes
void waveFrame(double seconds, const uint8_t *layer, uint8_t *out, size_t stride);
