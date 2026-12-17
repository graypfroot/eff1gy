#pragma once
#include <stddef.h>
typedef void CURL;
typedef long long curl_off_t;
typedef int CURLcode;
#define CURLE_OK 0
#define CURLE_SSL_CACERT_BADFILE 77
#define LIBCURL_VERSION_NUM 0x080400
struct curl_slist { char *data; struct curl_slist *next; };
struct curl_blob { void *data; size_t len; unsigned int flags; };
#define CURL_BLOB_NOCOPY 0
#define CURL_GLOBAL_DEFAULT 0
enum { CURLOPT_URL, CURLOPT_CAINFO_BLOB, CURLOPT_CAINFO, CURLOPT_USERAGENT, CURLOPT_NOSIGNAL, CURLOPT_CONNECTTIMEOUT, CURLOPT_TIMEOUT, CURLOPT_WRITEFUNCTION, CURLOPT_WRITEDATA,
  CURLOPT_HEADERFUNCTION, CURLOPT_HEADERDATA, CURLOPT_NOPROGRESS, CURLOPT_XFERINFOFUNCTION, CURLOPT_XFERINFODATA, CURLOPT_POST, CURLOPT_POSTFIELDS, CURLOPT_POSTFIELDSIZE_LARGE,
  CURLOPT_CUSTOMREQUEST, CURLOPT_HTTPGET, CURLOPT_HTTPHEADER, CURLINFO_RESPONSE_CODE };
// what the pretend website has
typedef struct { int on; long status; const char *note, *file; size_t size; char asked[256]; } StubWeb;
extern StubWeb stubWeb;
CURL *curl_easy_init(void);
void curl_easy_reset(CURL *);
CURLcode curl_easy_setopt(CURL *, int, ...);
CURLcode curl_easy_perform(CURL *);
CURLcode curl_easy_getinfo(CURL *, int, ...);
void curl_easy_cleanup(CURL *);
struct curl_slist *curl_slist_append(struct curl_slist *, const char *);
void curl_slist_free_all(struct curl_slist *);
CURLcode curl_global_init(long);
void curl_global_cleanup(void);
