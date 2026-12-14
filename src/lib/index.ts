import { t } from "./i18n";
import { isBDSP } from "./bdsp/detect";
import { isGen1, isGen2, SaveGen1, SaveGen2 } from "./gb";
import { isGen3, SaveGen3 } from "./gen3";
import { isGen4 } from "./gen4/detect";
import { isGen5 } from "./gen5/detect";
import { isGen6 } from "./gen6/detect";
import { isGen7 } from "./gen7/detect";
import { isLGPE } from "./lgpe/detect";
import type { SaveFile } from "./model";
import { isPLA } from "./pla/detect";
import { isSV } from "./sv/detect";
import { isSwSh } from "./swsh/detect";
import { isZA } from "./za/detect";

export * from "./model";
export { SaveGen1, SaveGen2, SaveGen3 };

interface Format {
  games: string;
  platform: string;
  test: (file: Uint8Array) => boolean;
  open: (file: Uint8Array) => SaveFile | Promise<SaveFile>;
}

export const FORMATS: Format[] = [
  { platform: "Game Boy", games: "Red · Green · Blue · Yellow", test: isGen1, open: (f) => new SaveGen1(f) },
  { platform: "Game Boy Color", games: "Gold · Silver · Crystal", test: isGen2, open: (f) => new SaveGen2(f) },
  { platform: "Game Boy Advance", games: "Ruby · Sapphire · Emerald · FireRed · LeafGreen", test: isGen3, open: (f) => new SaveGen3(f) },
  { platform: "Nintendo DS", games: "Diamond · Pearl · Platinum · HeartGold · SoulSilver", test: isGen4, open: async (f) => (await import("./gen4")).open(f) },
  { platform: "Nintendo DS", games: "Black · White · Black 2 · White 2", test: isGen5, open: async (f) => (await import("./gen5")).open(f) },
  { platform: "Nintendo 3DS", games: "X · Y · Omega Ruby · Alpha Sapphire", test: isGen6, open: async (f) => (await import("./gen6")).open(f) },
  { platform: "Nintendo 3DS", games: "Sun · Moon · Ultra Sun · Ultra Moon", test: isGen7, open: async (f) => (await import("./gen7")).open(f) },
  { platform: "Nintendo Switch", games: "Let's Go, Pikachu! · Let's Go, Eevee!", test: isLGPE, open: async (f) => (await import("./lgpe")).open(f) },
  { platform: "Nintendo Switch", games: "Brilliant Diamond · Shining Pearl", test: isBDSP, open: async (f) => (await import("./bdsp")).open(f) },
  { platform: "Nintendo Switch", games: "Sword · Shield", test: isSwSh, open: async (f) => (await import("./swsh")).open(f) },
  { platform: "Nintendo Switch", games: "Scarlet · Violet", test: isSV, open: async (f) => (await import("./sv")).open(f) },
  { platform: "Nintendo Switch", games: "Legends: Arceus", test: isPLA, open: async (f) => (await import("./pla")).open(f) },
  { platform: "Nintendo Switch", games: "Legends: Z-A", test: isZA, open: async (f) => (await import("./za")).open(f) },
];

export async function openSave(file: Uint8Array, fileName: string): Promise<SaveFile> {
  const format = FORMATS.find((f) => f.test(file));
  if (!format) {
    if (file.length && (file.every((b) => b === 0) || file.every((b) => b === 0xff))) {
      throw new Error(t("This save is empty. Start the game, save once, then try again."));
    }
    throw new Error(t("Unrecognized save file ({size} bytes)", { size: file.length.toLocaleString("en-US") }));
  }
  const save = await format.open(file);
  save.fileName = fileName;
  return save;
}
