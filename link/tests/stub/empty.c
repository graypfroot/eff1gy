// the parts of curl and mbedtls link uses, doing nothing. the checks never go near the network.
// a check can fill in stubWeb to pretend there's a website
#include <curl/curl.h>
#include <mbedtls/gcm.h>
#include <stdarg.h>
#include <string.h>

StubWeb stubWeb;
static char url[256];
static size_t (*write)(char*,size_t,size_t,void*);
static int (*progress)(void*,curl_off_t,curl_off_t,curl_off_t,curl_off_t);
static void *writeTo,*progressTo;

CURL *curl_easy_init(void){return stubWeb.on?&stubWeb:0;}
void curl_easy_reset(CURL*c){(void)c;write=0;progress=0;}
CURLcode curl_easy_setopt(CURL*c,int o,...){
	(void)c;
	va_list a;
	va_start(a,o);
	if(o==CURLOPT_URL){strncpy(url,va_arg(a,const char*),sizeof(url)-1);}
	if(o==CURLOPT_WRITEFUNCTION)write=va_arg(a,size_t(*)(char*,size_t,size_t,void*));
	if(o==CURLOPT_WRITEDATA)writeTo=va_arg(a,void*);
	if(o==CURLOPT_XFERINFOFUNCTION)progress=va_arg(a,int(*)(void*,curl_off_t,curl_off_t,curl_off_t,curl_off_t));
	if(o==CURLOPT_XFERINFODATA)progressTo=va_arg(a,void*);
	va_end(a);
	return 0;
}
CURLcode curl_easy_perform(CURL*c){
	(void)c;
	if(!stubWeb.on)return 1;
	strcpy(stubWeb.asked,url);
	const char*body=strstr(url,".txt")?stubWeb.note:stubWeb.file;
	size_t n=strstr(url,".txt")?strlen(stubWeb.note):stubWeb.size;
	for(size_t at=0;at<n;at+=1000){
		size_t k=n-at<1000?n-at:1000;
		if(progress&&progress(progressTo,n,at,0,0))return 42;
		if(write((char*)body+at,1,k,writeTo)!=k)return 23;
	}
	return 0;
}
CURLcode curl_easy_getinfo(CURL*c,int o,...){
	(void)c;(void)o;
	va_list a;
	va_start(a,o);
	if(stubWeb.on)*va_arg(a,long*)=stubWeb.status;
	va_end(a);
	return 0;
}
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
