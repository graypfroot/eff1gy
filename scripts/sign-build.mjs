import { createHash, createPrivateKey, sign } from "node:crypto";
import { readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "dist", "official.json");
rmSync(out, { force: true });

const key = process.env.EFF1GY_SIGN_KEY;
if (!key) {
  console.log("no signing key, this build stays unofficial");
  process.exit(0);
}

const CODE = /\.(m?js|cjs|html|css|json|webmanifest|wasm)$/;
const walk = (dir) => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n);
  return statSync(p).isDirectory() ? walk(p) : [p];
});

const files = {};
for (const file of [...walk(join(root, "dist")), ...walk(join(root, "electron"))].sort()) {
  if (file === out || !CODE.test(file)) continue;
  files[relative(root, file).split("\\").join("/")] = createHash("sha256").update(readFileSync(file)).digest("hex");
}

const version = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version;
const manifest = JSON.stringify({ version, files });
const sig = sign(null, Buffer.from(manifest), createPrivateKey(key)).toString("base64");
writeFileSync(out, JSON.stringify({ manifest, sig }));
console.log(`signed ${Object.keys(files).length} files for ${version}`);
