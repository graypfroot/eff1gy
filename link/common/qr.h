#pragma once
#include <stdint.h>

#define QR_MAX 41

// makes a qr code (byte mode, medium error correction, versions 1 to 6) for text. modules gets size*size bytes,
// 1 for dark. returns the size, or 0 if the text doesn't fit
int qrMake(const char *text, uint8_t modules[QR_MAX * QR_MAX]);
