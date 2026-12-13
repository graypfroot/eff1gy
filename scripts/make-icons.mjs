import sharp from "sharp";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const svg = await readFile(join(root, "public", "icon.svg"));
await sharp(svg, { density: 300 }).resize(512, 512).png().toFile(join(root, "build", "icon.png"));
console.log("build/icon.png");
