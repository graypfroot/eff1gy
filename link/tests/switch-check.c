#define _GNU_SOURCE
// runs the switch app's real request handling on a pc, with the system calls stubbed out.
//   switch-check          goes through moving a save in pieces, and everything that should be refused
//   switch-check screens DIR   draws every screen link can show, as pictures
//   switch-check screens DIR 300   writes that many frames of one screen to stdout instead, raw rgba
//   switch-check serve    answers length prefixed requests on stdin, so a test can put the real relay in front of it
int stubSaves = 1, stubReadOnly, stubHome = -1;
char stubNext[600];
#define LINK_VERSION "1.0.9"
#define main switch_main
#include "../switch/source/main.c"
#undef main

const StubSave *stubList;
static const char *iconDir;

// stands in for the jpeg decoder. the icon bytes are just the game's id, the picture comes from a file if there is one
int decodeIcon(const uint8_t *jpg, size_t size, uint8_t *rgba, int px) {
	static u8 rgb[256 * 256 * 3];
	u64 id;
	char path[200];
	if (size < 8) return 0;
	memcpy(&id, jpg, 8);
	snprintf(path, sizeof(path), "%s/%016lX.rgb", iconDir ? iconDir : ".", id);
	FILE *f = fopen(path, "rb");
	if (!f) return 0;
	int ok = fread(rgb, 1, sizeof(rgb), f) == sizeof(rgb);
	fclose(f);
	if (ok) shrinkIcon(rgb, rgba, px);
	return ok;
}

// the switch's own fonts aren't here, so those letters come out as boxes
int systemLetter(uint32_t code, int size, Letter *out) {
	if (code < 0x400 || code > 0x1F000) return 0;
	out->w = out->h = size - 3, out->x = 1, out->y = 4 - size, out->advance = size;
	for (int y = 0; y < out->h; y++)
		for (int x = 0; x < out->w; x++) out->grey[y * out->w + x] = !x || !y || x == out->w - 1 || y == out->h - 1 ? 255 : 0;
	return 1;
}

void systemExit(void) {}

static void picture(const char *dir, const char *name) {
	char path[300];
	static u8 full[SCREEN_W * SCREEN_H * 4];
	draw(shownIp);
	waveFrame(40, canvas, full, SCREEN_W * 4);
	snprintf(path, sizeof(path), "%s/%s.rgba", dir, name);
	FILE *f = fopen(path, "wb");
	if (!f) return;
	fwrite(full, 1, sizeof(full), f);
	fclose(f);
}

static void screens(const char *dir, int moving) {
	static const StubSave some[] = {
		{0x01008F6008C5E000, "Pok\xC3\xA9mon Violet", "caia"}, {0x01001F5010DFA000, "Pok\xC3\xA9mon\xE2\x84\xA2 Legends: Arceus", "caia"},
		{0x0100000011D90000, "Pok\xC3\xA9mon Brilliant Diamond", "caia"}, {0x0100000011D90000, "Pok\xC3\xA9mon Brilliant Diamond", "lmao"},
		{0x01008DB008C2C000, "Pok\xC3\xA9mon Shield", "lmao"}, {0x010003F003A34000, "Pok\xC3\xA9mon: Let\xE2\x80\x99s Go, Pikachu!", "caia"},
		{0x0100F43008C44000, "Pok\xC3\xA9mon Legends: Z-A", "\xE3\x83\x8A\xE3\x82\xA8\xE3\x83\x88\xE3\x83\xAB"}, {0x0100A3D008C5C000, "Pok\xC3\xA9mon Scarlet", "a really long user name here"},
	};
	stubList = some, iconDir = dir;
	shownIp = 0x5C28A8C0;
	snprintf(code, sizeof(code), "482913");
	stubSaves = 6;
	scan();
	picture(dir, "1-off");
	remoteToggle();
	picture(dir, "2-reaching");
	snprintf(remote.note, sizeof(remote.note), "Waiting for Eff1gy"), remote.up = 1;
	picture(dir, "3-on");
	asking = 1;
	picture(dir, "4-ask");
	asking = 0;
	if (moving) {
		static u8 full[SCREEN_W * SCREEN_H * 4];
		draw(shownIp);
		for (int i = 0; i < moving; i++) {
			waveFrame(i / 30.0, canvas, full, SCREEN_W * 4);
			fwrite(full, 1, sizeof(full), stdout);
		}
		return;
	}
	remote.up = 0, remoteTrouble(&remote, 60, 1546300800);
	snprintf(status, sizeof(status), "Said no to a phone or PC");
	picture(dir, "5-clock");
	remote.up = 1, snprintf(remote.note, sizeof(remote.note), "Waiting for Eff1gy");
	snprintf(status, sizeof(status), "Writing the save. Don't close Eff1gy Link.");
	updateState = UPDATE_NONE;
	stubSaves = 8, firstShown = 1;
	scan();
	picture(dir, "6-many");
	remoteToggle();
	snprintf(status, sizeof(status), "Only live editing works from the album. Close the game to move saves.");
	stubSaves = 1;
	scan();
	picture(dir, "7-one");
	updateState = UPDATE_THERE, snprintf(update.version, sizeof(update.version), "1.0.12");
	updateTick(0);
	picture(dir, "9-update");
	updateState = UPDATE_NONE;
	stubSaves = 0;
	scan();
	shownIp = 0;
	picture(dir, "8-nothing");
}

int liveGame(u64 *title) { *title = 0x0100A3D008C5C000ULL; return 0; }
int liveScan(u32 a, u32 b, u32 c, char *out, int max) { (void)a, (void)b, (void)c; snprintf(out, max, "[]"); return 0; }
int liveRead(u64 a, u64 n, u8 *out) { (void)a; memset(out, 9, n); return 0; }
int liveWrite(u64 a, const u8 *d, u64 n, const char *w, u8 *c) { (void)a, (void)d, (void)n, (void)w, (void)c; return 0; }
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
	fprintf(stderr, "FAIL %s: %s\n", what, got ? got : "");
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

static void updates(void) {
	const char *path = "sdmc:/switch/Eff1gy Link.nro";
	static u8 fresh[300000], now[300001];
	static char note[200];
	char hex[65];
	Update u;
	for (u32 i = 0; i < sizeof(fresh); i++) fresh[i] = (u8)(i * 7 + (i >> 8));
	sumOf(fresh, sizeof(fresh), hex);

	static const struct { const char *theirs, *mine; int newer; } V[] = {{"1.0.10", "1.0.9", 1}, {"1.0.9", "1.0.9", 0}, {"1.0.8", "1.0.9", 0}, {"2.0.0", "1.9.9", 1}, {"0.9.99", "1.0.0", 0}, {"1.0", "0.0.1", 0}, {"1.0.10x", "1.0.9", 0}, {"-1.0.0", "0.0.1", 0}};
	for (size_t i = 0; i < sizeof(V) / sizeof(V[0]); i++) {
		snprintf(note, sizeof(note), "%s 300000 %s\n", V[i].theirs, hex);
		want("which one is newer", updateRead(note, strlen(note), V[i].mine, &u) == V[i].newer, V[i].theirs);
	}
	static const char *const JUNK[] = {"", "<!DOCTYPE html><html>not found</html>", "1.0.10 300000", "1.0.10 300000 abc", "1.0.10 999999999 %s", "1.0.10 12 %s", "1.0.10 300000 %.63sZ"};
	for (size_t i = 0; i < sizeof(JUNK) / sizeof(JUNK[0]); i++) {
		snprintf(note, sizeof(note), JUNK[i], hex);
		want("junk isn't an update", !updateRead(note, strlen(note), "1.0.9", &u), note);
	}

	system("mkdir -p sdmc:/switch");
	FILE *f = fopen(path, "wb");
	fputs("the old one", f);
	fclose(f);
	snprintf(note, sizeof(note), "1.0.10 %zu %s\n", sizeof(fresh), hex);
	stubWeb.on = 1, stubWeb.status = 200, stubWeb.note = note, stubWeb.file = (const char *)fresh, stubWeb.size = sizeof(fresh);

	updateBegin("ux0:/somewhere.nro");
	want("needs to know where it is", updateIs() == UPDATE_NONE, NULL);
	updateBegin(path);
	updateWork(NULL);
	want("finds it", updateIs() == UPDATE_THERE && strstr(stubWeb.asked, "/link/switch.txt"), stubWeb.asked);
	want("says so", !updateTick(0) && strstr(status, "1.0.10 is out"), status);

	// one that isn't what the note says never gets near the sd card
	fresh[1234] ^= 1;
	updateTick(1);
	want("gets it", updateIs() == UPDATE_GETTING && strstr(status, "Getting"), status);
	updateWork(NULL);
	updateTick(0);
	want("a broken one is refused", updateIs() == UPDATE_FAILED && strstr(status, "didn't arrive") && slurp(path, now, sizeof(now)) == 11, status);
	fresh[1234] ^= 1;
	stubWeb.status = 404;
	updateTick(1), updateWork(NULL), updateTick(0);
	want("so is a missing one", updateIs() == UPDATE_FAILED && slurp(path, now, sizeof(now)) == 11, status);
	stubWeb.status = 200, stubWeb.size = sizeof(fresh) / 2;
	updateTick(1), updateWork(NULL), updateTick(0);
	want("and half of one", updateIs() == UPDATE_FAILED && slurp(path, now, sizeof(now)) == 11, status);
	stubWeb.size = sizeof(fresh);

	updateTick(1), updateWork(NULL);
	want("right address", strstr(stubWeb.asked, "/link/Eff1gy-Link-1.0.10.nro") != NULL, stubWeb.asked);
	system("mkdir 'sdmc:/switch/Eff1gy Link.nro.new'");
	want("can't write it", !updateTick(0) && strstr(status, "SD card") && slurp(path, now, sizeof(now)) == 11, status);
	system("rm -rf 'sdmc:/switch/Eff1gy Link.nro.new'");
	want("keeps saying so", !updateTick(0) && strstr(status, "SD card"), status);
	updateTick(1), updateWork(NULL);
	want("takes its place", updateTick(0) == 1 && slurp(path, now, sizeof(now)) == sizeof(fresh) && !memcmp(now, fresh, sizeof(fresh)), status);
	want("starts again", !strcmp(stubNext, "sdmc:/switch/Eff1gy Link.nro|\"sdmc:/switch/Eff1gy Link.nro\""), stubNext);
	want("leaves nothing behind", !system("test $(ls sdmc:/switch | wc -l) = 1"), NULL);
	updateStop = 1;
	want("stopping cuts it short", updateFetch("nro", &update, now, NULL, &updateStop) == 42, NULL);
	updateEnd();
	updateState = UPDATE_NONE, updateStop = 0;
	stubWeb.on = 0;
}

int main(int argc, char **argv) {
	buf = malloc(MAX_SAVE), old = malloc(MAX_SAVE), json = malloc(64 * MAX_FOUND * 4), liveBuf = malloc(LIVE_MAX), liveCheck = malloc(LIVE_MAX);
	snprintf(code, sizeof(code), "123456");
	scan();
	FILE *real = stdout;
	if (argc > 2 && !strcmp(argv[1], "screens")) {
		screens(argv[2], argc > 3 ? atoi(argv[3]) : 0);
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

	// the console can't write and can't put the old one back either: it has to say where the backup is
	stubReadOnly = 1;
	sumOf(was, N, hex);
	ask("STAGE 4435308", NULL, 0, NULL, NULL);
	for (u32 at = 0; at < N; at += P) {
		snprintf(cmd, sizeof(cmd), "FILL %u", at);
		ask(cmd, was + at, N - at < P ? N - at : P, NULL, NULL);
	}
	snprintf(cmd, sizeof(cmd), "PUTS " ID " 4 %u %s", N, hex);
	a = ask(cmd, NULL, 0, NULL, NULL);
	want("a failed write says so", strstr(a, "old one is in sd:/eff1gy/backups") != NULL, a);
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
	want("short names", !strcmp(shortName("Pok\xC3\xA9mon\xE2\x84\xA2: Let's Go, Eevee!"), "Let's Go, Eevee!") && !strcmp(shortName("Pok\xC3\xA9mon"), "Pok\xC3\xA9mon"), NULL);
	want("broken letters", canvasTextWidth(FONT_TEXT, "a\xC3") > 0 && canvasTextWidth(FONT_TEXT, "\xFF\xE3\x83") > 0, NULL);
	want("nonsense", !strncmp(ask("HELLO", NULL, 0, NULL, NULL), "ERR", 3), NULL);

	updates();

	fprintf(stderr, bad ? "%d things wrong\n" : "ok: a 4.4 mb save goes out and back in pieces, broken ones never get written, the old save is backed up, and link updates itself\n", bad);
	return bad != 0;
}
