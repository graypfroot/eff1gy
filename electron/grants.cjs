const fs = require("node:fs");
const path = require("node:path");

const LIMIT = 500;

function key(p) {
  const full = path.resolve(p);
  return process.platform === "win32" || process.platform === "darwin" ? full.toLowerCase() : full;
}

function createGrants(store) {
  const files = new Map();
  const dirs = new Map();
  try {
    const saved = JSON.parse(fs.readFileSync(store, "utf8"));
    for (const p of saved.files ?? []) files.set(key(p), path.resolve(p));
    for (const p of saved.dirs ?? []) dirs.set(key(p), path.resolve(p));
  } catch {}

  const save = () => {
    const last = (m) => [...m.values()].slice(-LIMIT);
    try {
      fs.mkdirSync(path.dirname(store), { recursive: true });
      fs.writeFileSync(store, JSON.stringify({ files: last(files), dirs: last(dirs) }));
    } catch {}
  };
  const add = (map, p) => {
    if (!p || typeof p !== "string") return;
    const k = key(p);
    map.delete(k);
    map.set(k, path.resolve(p));
    while (map.size > LIMIT) map.delete(map.keys().next().value);
    save();
  };

  return {
    file: (p) => add(files, p),
    dir: (p) => add(dirs, p),
    hasFile: (p) => typeof p === "string" && !!p && files.has(key(p)),
    hasDir: (p) => typeof p === "string" && !!p && dirs.has(key(p)),
  };
}

module.exports = { createGrants };
