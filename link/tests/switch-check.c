#define _GNU_SOURCE
// runs the switch app's real request handling on a pc, with the system calls stubbed out.
//   switch-check          goes through moving a save in pieces, and everything that should be refused
//   switch-check screen   prints what the console shows
//   switch-check serve    answers length prefixed requests on stdin, so a test can put the real relay in front of it
int stubSaves = 1, stubReadOnly, stubHome = -1;
#define main switch_main
#include "../switch/source/main.c"
#undef main

int liveGame(u64 *title) { *title = 0x0100A3D008C5C000ULL; return 0; }
int liveScan(u32 a, u32 b, u32 c, char *out, int max) { (void)a, (void)b, (void)c; snprintf(out, max, "[]"); return 0; }
int liveRead(u64 a, u64 n, u8 *out) { (void)a; memset(out, 9, n); return 0; }
int liveWrite(u64 a, const u8 *d, u64 n, u8 *c) { (void)a, (void)d, (void)n, (void)c; return 0; }
void liveExit(void) {}

#define ID "0100A3D008C5C000-00000000000011110000000000002222"
static u64 seq = 1;
static int bad;

// sends one request through the same door a phone's goes through. returns the answer's line, body ends up in *out
static const char *ask(const char *cmd, const void *body, u32 n, const u8 **out, u32 *len) {
	static char line[256];
	int k = sprintf((char *)remote.msg, "%lu %s\n", seq++, cmd);
	if (n) memcpy(remote.msg + k, body, n);
	remote.msgLen = k + n;
	remote.state = REMOTE_ASKED;
	serveRemote(1);
	u32 nl = 0;
	while (nl < remote.msgLen && remote.msg[nl] != '\n') nl++;
	snprintf(line, sizeof(line), "%.*s", (int)nl, remote.msg);
	if (out) *out = remote.msg + nl + 1;
	if (len) *len = remote.msgLen - nl - 1;
	return strchr(line, ' ') + 1;
}

static void want(const char *what, int ok, const char *got) {
	if (ok) return;
	printf("FAIL %s: %s\n", what, got ? got : "");
	bad++;
}

static u32 slurp(const char *path, u8 *into, u32 max) {
	FILE *f = fopen(path, "rb");
	if (!f) return 0;
	u32 n = fread(into, 1, max, f);
	fclose(f);
	return n;
}

static void sumOf(const u8 *d, u32 n, char *hex) {
	u8 s[32];
	sha256(d, n, s);
	toHex(s, 32, hex);
}

int main(int argc, char **argv) {
	buf = malloc(MAX_SAVE), old = malloc(MAX_SAVE), json = malloc(64 * MAX_FOUND * 4), liveBuf = malloc(LIVE_MAX), liveCheck = malloc(LIVE_MAX);
	if (argc > 2) stubSaves = atoi(argv[2]);
	snprintf(code, sizeof(code), "123456");
	scan();
	FILE *real = stdout;
	if (argc > 1 && !strcmp(argv[1], "screen")) {
		shownIp = 0x2A01A8C0;
		if (argc > 3) remoteToggle();
		if (argc > 4) asking = 1;
		draw(shownIp);
		return 0;
	}
	remoteToggle();
	if (argc > 1 && !strcmp(argv[1], "serve")) {
		u32 n;
		int keep = dup(1);
		real = fdopen(keep, "wb");
		freopen("/dev/null", "w", stdout);
		while (fread(&n, 4, 1, stdin) == 1 && n <= REMOTE_MAX && fread(remote.msg, 1, n, stdin) == n) {
			remote.msgLen = n;
			remote.state = REMOTE_ASKED;
			serveRemote(1);
			fwrite(&remote.msgLen, 4, 1, real);
			fwrite(remote.msg, 1, remote.msgLen, real);
			fflush(real);
		}
		return 0;
	}

	// a save as big as scarlet and violet get, bigger than one message
	const u32 N = 4435308, P = 1536 * 1024;
	u8 *was = malloc(N), *next = malloc(N), *got = malloc(N);
	for (u32 i = 0; i < N; i++) was[i] = (u8)(i * 31 + (i >> 9)), next[i] = was[i] ^ (i % 977 == 0 ? 0x5A : 0);
	FILE *f = fopen("save:/main", "wb");
	fwrite(was, 1, N, f);
	fclose(f);
	scan();
	freopen("/dev/null", "w", stdout);
	const u8 *d;
	u32 len;
	char cmd[200], hex[65];
	const char *a;

	a = ask("OPEN " ID " 4", NULL, 0, &d, &len);
	sumOf(was, N, hex);
	snprintf(cmd, sizeof(cmd), "%u %s", N, hex);
	want("open tells size and sum", !strncmp(a, "OK", 2) && len == strlen(cmd) && !memcmp(d, cmd, len), a);
	for (u32 at = 0; at < N; at += P) {
		u32 n = N - at < P ? N - at : P;
		snprintf(cmd, sizeof(cmd), "PIECE %u %u", at, n);
		a = ask(cmd, NULL, 0, &d, &len);
		if (len == n) memcpy(got + at, d, n);
	}
	want("pieces add up", !memcmp(got, was, N), a);
	want("past the end", !strncmp(ask("PIECE 4435300 100", NULL, 0, NULL, NULL), "ERR", 3), NULL);
	want("huge numbers", !strncmp(ask("PIECE 4294967295 4294967295", NULL, 0, NULL, NULL), "ERR", 3), NULL);
	want("whole save at once", strstr(ask("GET " ID " 4", NULL, 0, NULL, NULL), "too big to send") != NULL, NULL);
	want("piece after that", !strncmp(ask("PIECE 0 10", NULL, 0, NULL, NULL), "ERR", 3), NULL);

	sumOf(next, N, hex);
	snprintf(cmd, sizeof(cmd), "STAGE %u", N);
	want("stage", !strncmp(ask(cmd, NULL, 0, NULL, NULL), "OK", 2), NULL);
	want("a gap", !strncmp(ask("FILL 5000", next + 5000, 100, NULL, NULL), "ERR", 3), NULL);
	ask("FILL 0", next, P, NULL, NULL);
	snprintf(cmd, sizeof(cmd), "PUTS " ID " 4 %u %s", N, hex);
	a = ask(cmd, NULL, 0, NULL, NULL);
	want("half a save is refused", strstr(a, "went missing") != NULL, a);
	want("and nothing got written", slurp("save:/main", got, N) == N && !memcmp(got, was, N), NULL);

	for (int twist = 0; twist < 2; twist++) {
		char put[200];
		snprintf(put, sizeof(put), "%s", cmd);
		snprintf(cmd, sizeof(cmd), "STAGE %u", N);
		ask(cmd, NULL, 0, NULL, NULL);
		if (!twist) next[N / 2] ^= 1;
		for (u32 at = 0; at < N; at += P) {
			char fill[40];
			snprintf(fill, sizeof(fill), "FILL %u", at);
			a = ask(fill, next + at, N - at < P ? N - at : P, NULL, NULL);
			if (at == P) a = ask(fill, next + at, P, NULL, NULL);
			want("fill", !strncmp(a, "OK", 2), a);
		}
		if (!twist) next[N / 2] ^= 1;
		snprintf(cmd, sizeof(cmd), "%s", put);
		a = ask(cmd, NULL, 0, NULL, NULL);
		slurp("save:/main", got, N);
		if (!twist) want("one wrong bit is refused", strstr(a, "nothing was written") && !memcmp(got, was, N), a);
		else want("the whole save lands", !strncmp(a, "OK 0", 4) && !memcmp(got, next, N), a);
	}
	want("only once", !strncmp(ask(cmd, NULL, 0, NULL, NULL), "ERR", 3), NULL);
	FILE *ls = popen("cat sdmc:/eff1gy/backups/*/*-main | sha256sum", "r");
	char backupSum[65] = "";
	if (ls) {
		if (fscanf(ls, "%64s", backupSum) != 1) backupSum[0] = 0;
		pclose(ls);
	}
	sumOf(was, N, hex);
	want("the old save got backed up", !strcmp(backupSum, hex), backupSum);

	// the console can't write: the old save has to come back
	stubReadOnly = 1;
	sumOf(was, N, hex);
	ask("STAGE 4435308", NULL, 0, NULL, NULL);
	for (u32 at = 0; at < N; at += P) {
		snprintf(cmd, sizeof(cmd), "FILL %u", at);
		ask(cmd, was + at, N - at < P ? N - at : P, NULL, NULL);
	}
	snprintf(cmd, sizeof(cmd), "PUTS " ID " 4 %u %s", N, hex);
	a = ask(cmd, NULL, 0, NULL, NULL);
	want("a failed write says so", strstr(a, "old one was put back") != NULL, a);
	stubReadOnly = 0;

	// a game open behind the album leaves no room for saves
	u8 *b = buf;
	buf = NULL;
	want("no room", strstr(ask("STAGE 100", NULL, 0, NULL, NULL), "no room") != NULL, NULL);
	want("no room to read", !strncmp(ask("OPEN " ID " 4", NULL, 0, NULL, NULL), "ERR", 3), NULL);
	want("live still works", !strncmp(ask("GAME", NULL, 0, NULL, NULL), "OK", 2), NULL);
	buf = b;
	want("unknown save", !strncmp(ask("OPEN 0100000000000000-0 4", NULL, 0, NULL, NULL), "ERR", 3), NULL);
	stubSaves = 4, stubHome = 1;
	a = ask("LIST", NULL, 0, &d, &len);
	want("home isn't a game", foundCount == 3 && !memmem(d, len, "010015F008C54000", 16), a);
	want("home can't be opened", !strncmp(ask("OPEN 010015F008C54000-00000000000011110000000000002222 4", NULL, 0, NULL, NULL), "ERR", 3), NULL);
	char accent[] = "Pok\xC3\xA9mon \xE3\x83\x9D \xF0\x9F\x90\xA2!";
	plain(accent);
	want("plain letters", !strcmp(accent, "Pokemon ? ?!"), accent);
	want("nonsense", !strncmp(ask("HELLO", NULL, 0, NULL, NULL), "ERR", 3), NULL);

	fprintf(stderr, bad ? "%d things wrong\n" : "ok: a 4.4 mb save goes out and back in pieces, broken ones never get written, the old save is backed up\n", bad);
	return bad != 0;
}
