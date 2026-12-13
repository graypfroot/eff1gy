import { blankGen1, blankGen2, blankGen3 } from "./fixtures";
import { blankBDSP } from "./fixtures-bdsp";
import { blankGen4 } from "./fixtures-gen4";
import { blankGen5 } from "./fixtures-gen5";
import { blankGen6 } from "./fixtures-gen6";
import { blankGen7 } from "./fixtures-gen7";
import { blankLGPE } from "./fixtures-lgpe";
import { blankPLA } from "./fixtures-pla";
import { blankSV } from "./fixtures-sv";
import { blankSwSh } from "./fixtures-swsh";
import { blankZA } from "./fixtures-za";

export const BUILDERS: Record<string, () => Uint8Array> = {
  r: () => blankGen1(), g: () => blankGen2(false), c: () => blankGen2(true),
  rj: () => blankGen1(true), gj: () => blankGen2(false, true), cj: () => blankGen2(true, true),
  rs: () => blankGen3("RS"), e: () => blankGen3("E"), frlg: () => blankGen3("FRLG"),
  dp: () => blankGen4("DP"), pt: () => blankGen4("Pt"), hgss: () => blankGen4("HGSS"),
  bw: () => blankGen5("BW"), b2w2: () => blankGen5("B2W2"),
  xy: () => blankGen6("XY"), oras: () => blankGen6("ORAS"),
  sm: () => blankGen7("SM"), usum: () => blankGen7("USUM"),
  lgpe: () => blankLGPE(), bdsp: () => blankBDSP(0x34),
  swsh: () => blankSwSh(), sv: () => blankSV(), pla: () => blankPLA(), za: () => blankZA(),
};
