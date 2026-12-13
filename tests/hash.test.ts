import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { crc16ccitt, md5, sha1, sha256 } from "../src/lib/hash";

const text = (s: string) => new TextEncoder().encode(s);

describe("hashes", () => {
  it("matches the standard CRC-16/CCITT-FALSE check value", () => {
    expect(crc16ccitt(text("123456789"))).toBe(0x29b1);
  });

  it("matches node:crypto at every padding boundary", () => {
    for (const len of [0, 1, 55, 56, 63, 64, 65, 119, 120, 1000, 70000]) {
      const d = Uint8Array.from({ length: len }, (_, i) => (i * 31 + 7) & 0xff);
      for (const [name, fn] of [["sha256", sha256], ["sha1", sha1], ["md5", md5]] as const) {
        expect(Buffer.from(fn(d)).toString("hex"), `${name} ${len}`).toBe(createHash(name).update(d).digest("hex"));
      }
    }
  });
});
