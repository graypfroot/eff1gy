// the parts of curl and mbedtls link uses, doing nothing. the checks never go near the network
#include <curl/curl.h>
#include <mbedtls/gcm.h>

CURL *curl_easy_init(void){return 0;}
void curl_easy_reset(CURL*c){(void)c;}
CURLcode curl_easy_setopt(CURL*c,int o,...){(void)c;(void)o;return 0;}
CURLcode curl_easy_perform(CURL*c){(void)c;return 1;}
CURLcode curl_easy_getinfo(CURL*c,int o,...){(void)c;(void)o;return 0;}
void curl_easy_cleanup(CURL*c){(void)c;}
struct curl_slist*curl_slist_append(struct curl_slist*l,const char*s){(void)s;return l;}
void curl_slist_free_all(struct curl_slist*l){(void)l;}
void mbedtls_gcm_init(mbedtls_gcm_context*g){(void)g;}
int mbedtls_gcm_setkey(mbedtls_gcm_context*g,int a,const unsigned char*k,unsigned int b){(void)g;(void)a;(void)k;(void)b;return 0;}
int mbedtls_gcm_auth_decrypt(mbedtls_gcm_context*g,size_t a,const unsigned char*b,size_t c,const unsigned char*d,size_t e,const unsigned char*f,size_t h,const unsigned char*i,unsigned char*j){(void)g;(void)a;(void)b;(void)c;(void)d;(void)e;(void)f;(void)h;(void)i;(void)j;return 1;}
int mbedtls_gcm_crypt_and_tag(mbedtls_gcm_context*g,int a,size_t b,const unsigned char*c,size_t d,const unsigned char*e,size_t f,const unsigned char*h,unsigned char*i,size_t j,unsigned char*k){(void)g;(void)a;(void)b;(void)c;(void)d;(void)e;(void)f;(void)h;(void)i;(void)j;(void)k;return 0;}
void mbedtls_gcm_free(mbedtls_gcm_context*g){(void)g;}
CURLcode curl_global_init(long f) { (void)f; return 0; }
void curl_global_cleanup(void) {}
