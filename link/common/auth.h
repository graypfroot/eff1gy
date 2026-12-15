#pragma once
#include <stddef.h>
#include <stdint.h>

void sha256(const void *data, size_t size, uint8_t out[32]);
void hmacSha256(const void *key, size_t keySize, const void *data, size_t size, uint8_t out[32]);
void toHex(const uint8_t *in, size_t size, char *out);
int sameHex(const char *a, const char *b, size_t size);
