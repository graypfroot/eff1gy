import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const { official } = createRequire(import.meta.url)("../electron/official.cjs") as {
  official(root: string, version: string, key?: string): Promise<boolean>;
};

const root = mkdtempSync(join(tmpdir(), "eff1gy-official-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const pair = () => {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  return { pub: publicKey.export({ type: "spki", format: "pem" }).toString(), priv: privateKey };
};

function build(priv: ReturnType<typeof pair>["priv"], version = "1.2.3") {
  mkdirSync(join(root, "dist"), { recursive: true });
  mkdirSync(join(root, "electron"), { recursive: true });
  writeFileSync(join(root, "dist", "index.html"), "<p>hi</p>");
  writeFileSync(join(root, "electron", "main.cjs"), "console.log(1)");
  const files: Record<string, string> = {};
  for (const f of ["dist/index.html", "electron/main.cjs"]) {
    files[f] = createHash("sha256").update(f === "dist/index.html" ? "<p>hi</p>" : "console.log(1)").digest("hex");
  }
  const manifest = JSON.stringify({ version, files });
  writeFileSync(join(root, "dist", "official.json"), JSON.stringify({ manifest, sig: sign(null, Buffer.from(manifest), priv).toString("base64") }));
}

describe("official build stamp", () => {
  const mine = pair();

  it("passes a build signed with the official key", async () => {
    build(mine.priv);
    expect(await official(root, "1.2.3", mine.pub)).toBe(true);
  });

  it("fails when a file was changed", async () => {
    build(mine.priv);
    writeFileSync(join(root, "electron", "main.cjs"), "console.log('scam')");
    expect(await official(root, "1.2.3", mine.pub)).toBe(false);
  });

  it("fails for the wrong version, a missing stamp, or someone else's key", async () => {
    build(mine.priv);
    expect(await official(root, "9.9.9", mine.pub)).toBe(false);
    build(pair().priv);
    expect(await official(root, "1.2.3", mine.pub)).toBe(false);
    rmSync(join(root, "dist", "official.json"));
    expect(await official(root, "1.2.3", mine.pub)).toBe(false);
  });
});
