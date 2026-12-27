import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const RUNTIME_KEYS = [
  "Open this save in Eff1gy?",
  "Open",
  "This Eff1gy Link is too old. Update it on your console.",
  "too many wrong codes, wait a few minutes",
  "the upload got changed on the way, nothing was written",
  "mGBA stopped answering, is the game paused?",
  "The Eff1gy script isn't running in mGBA. Load eff1gy.lua from Tools > Scripting.",
  "no game loaded in mGBA",
  "that address isn't in the game's ram",
  "the write didn't stick",
  "no game running, start it, press HOME and open Eff1gy Link from the album",
  "not enough memory to look inside the game",
  "couldn't look inside the game, is Atmosphere running?",
  "can't read that part of the game",
  "that write is too big",
  "that slot didn't pass its checksum, nothing was written",
  "couldn't write to the game",
  "Put at least one Pokémon in a box and save in the game first.",
  "The boxes in the game don't match this save. Save in the game, open that save in Eff1gy, then go live again.",
  "The game has more than one set of boxes in memory and they don't agree, so nothing was touched.",
  "Couldn't tell exactly where the boxes are in the game, so nothing was touched.",
  "Items", "Key Items", "TMs & HMs", "Medicine", "Berries", "TMs", "Candy", "Power-Ups", "Catching", "Battle", "Mail", "Balls", "Battle Items", "PC",
  "Z-Crystals", "Poké Balls", "Other Items", "Treasures", "Picnic", "Materials", "TMs & TRs", "Ingredients", "Roto Powers", "Mega Stones", "Satchel",
  "Item Storage", "Recipes",
  "Hidden Ability", "N's Pokémon", "Pokéstar fame", "Encounter type", "Cool", "Beauty", "Cute", "Smart", "Tough", "Sheen", "{stat} AV",
  "{stat} hyper trained", "Height", "Weight", "Favorite", "Current handler", "Handler name", "Handler gender", "Shiny Leaves (bits)",
  "Handler friendship", "OT affection", "Handler affection", "3DS country", "3DS sub-region", "3DS console region", "Hyper Trained {stat}",
  "Marking {mark}", "Contest: {stat}", "Tera Type (original)", "Tera Type (changed to)", "Obedience level", "Height scalar", "Weight scalar", "Scale",
  "Dynamax Level", "Gigantamax Factor", "Clever", "Handler language", "Encounter type (Gen 4)", "Alpha", "Noble", "Effort Level {stat}", "Alpha move",
  "Mastered move flags (hex)", "Purchased move flags (hex)",
  "Original Trainer", "Latest handler", "Male", "Female", "Japan", "Americas", "Europe", "China", "Korea", "Taiwan", "No", "Yes", "Blue", "Pink",
  "Not changed",
  "Boxes", "Trainer", "Bag", "Main", "Stats", "Moves", "Origin",
  "Japanese", "English", "French", "Italian", "German", "Spanish", "Korean", "Chinese (Simplified)", "Chinese (Traditional)", "Same as the game",
  "wrong code", "can't read the cartridge", "can't read that save", "unknown save", "that save is the wrong size for this game",
  "the cartridge write failed, the old save is in sd:/eff1gy/backups", "the cartridge write failed, the old save was put back",
  "can't read the current save", "couldn't write the save", "unknown request", "can't read that save, close the game first",
  "can't read the current save, close the game first", "couldn't write the save, the old one was put back",
  "couldn't back up the save to the SD card, nothing was written", "the save changed since Eff1gy opened it, nothing was written",
  "the game changed that slot, nothing was written", "there isn't room in the save to write it safely, nothing was written", "the save didn't check out after writing, the old one is in sd:/eff1gy/backups",
  "The console stopped answering", "The console sent something unexpected", "The console sent something too big to be a save", "The connection dropped",
  "File is too large to be a save", "Eff1gy can only open files you picked", "Eff1gy Link isn't open on the console", "That plugin is too big",
  "Plugins have to be .js files",
  "Another program changed this file since Eff1gy read it", "Couldn't make a backup, so the file wasn't touched", "Can't export over a save, pick another file",
  "The new file didn't read back right, so the old one was kept",
  "Discard unsaved changes?", "Discard", "Cancel", "Save files", "All files", "Pokémon files", "Edit",
  "PC storage", "Misc", "Save data", "General block", "Storage block", "Current box", "Clock offset", "Berries last grew",
];

const walk = (d: string): string[] =>
  readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : /\.tsx?$/.test(e.name) ? [join(d, e.name)] : []));

export function sourceKeys(root = "src"): string[] {
  const keys = new Set<string>(RUNTIME_KEYS);
  for (const f of walk(root)) {
    const src = readFileSync(f, "utf8");
    for (const m of src.matchAll(/\b(?:t|tNodes)\(\s*("(?:[^"\\]|\\.)*")/g)) keys.add(JSON.parse(m[1]));
    for (const m of src.matchAll(/\bt\(\s*([A-Z_]+)\b/g)) {
      const def = new RegExp(`const ${m[1]}\\s*=\\s*("(?:[^"\\\\]|\\\\.)*")`).exec(src) ?? new RegExp(`const ${m[1]}\\s*=\\s*\\n\\s*("(?:[^"\\\\]|\\\\.)*")`).exec(src);
      if (def) keys.add(JSON.parse(def[1]));
    }
    for (const m of src.matchAll(/title: ("(?:[^"\\]|\\.)*"), text:/g)) keys.add(JSON.parse(m[1]));
  }
  return [...keys].sort();
}
