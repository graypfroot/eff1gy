import sharp from "sharp";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const custom = ["png", "jpg", "jpeg", "webp", "gif"].map((e) => join(root, "build", `logo.${e}`)).find(existsSync);
const source = custom ?? join(root, "build", "logo.svg");

async function render(size, out) {
  const radius = Math.round(size * 0.22);
  const mask = Buffer.from(`<svg width="${size}" height="${size}"><rect width="${size}" height="${size}" rx="${radius}" ry="${radius}"/></svg>`);
  await sharp(source, { density: 300 })
    .resize(size, size, { fit: "cover", kernel: "lanczos3" })
    .composite([{ input: mask, blend: "dest-in" }])
    .png()
    .toFile(out);
  console.log(out);
}

await render(512, join(root, "build", "icon.png"));
await render(256, join(root, "public", "icon.png"));
