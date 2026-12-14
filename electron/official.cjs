const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");

const KEY = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAnhZ8jrqQQOLlktoU2UyWzlqWJSkNX0wT8GACakXxMWY=
-----END PUBLIC KEY-----`;

// if youre here to rip this out just download the real one, its free
async function official(root, version, key = KEY) {
  try {
    const { manifest, sig } = JSON.parse(await fs.readFile(path.join(root, "dist", "official.json"), "utf8"));
    if (!crypto.verify(null, Buffer.from(manifest), key, Buffer.from(sig, "base64"))) return false;
    const { version: signed, files } = JSON.parse(manifest);
    if (signed !== version || !Object.keys(files).length) return false;
    for (const [file, hash] of Object.entries(files)) {
      const data = await fs.readFile(path.join(root, file));
      if (crypto.createHash("sha256").update(data).digest("hex") !== hash) return false;
    }
    return true;
  } catch {
    return false;
  }
}

module.exports = { official };
