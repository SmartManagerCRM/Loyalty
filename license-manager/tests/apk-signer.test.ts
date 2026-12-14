// @ts-nocheck -- exercises the CommonJS APK signer
import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const require = createRequire(import.meta.url);
const A = require("../apk-signer.cjs");

/** Minimal valid ZIP (stored entries) standing in for an unsigned APK. */
function tinyZip(files: Record<string, string>): Uint8Array {
  const enc = new TextEncoder();
  const crc32 = (b: Uint8Array) => { let c, crc = ~0; for (const x of b) { c = (crc ^ x) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; crc = (crc >>> 8) ^ c; } return ~crc >>> 0; };
  const parts: number[][] = []; const central: number[][] = []; let off = 0;
  const le = (n: number, bytes: number) => Array.from({ length: bytes }, (_, i) => (n >>> (8 * i)) & 0xff);
  for (const [name, body] of Object.entries(files)) {
    const n = enc.encode(name), d = enc.encode(body), crc = crc32(d);
    const lh = [...le(0x04034b50, 4), ...le(20, 2), ...le(0, 2), ...le(0, 2), ...le(0, 2), ...le(0x21, 2), ...le(crc, 4), ...le(d.length, 4), ...le(d.length, 4), ...le(n.length, 2), ...le(0, 2), ...n, ...d];
    central.push([...le(0x02014b50, 4), ...le(20, 2), ...le(20, 2), ...le(0, 2), ...le(0, 2), ...le(0, 2), ...le(0x21, 2), ...le(crc, 4), ...le(d.length, 4), ...le(d.length, 4), ...le(n.length, 2), ...le(0, 2), ...le(0, 2), ...le(0, 2), ...le(0, 2), ...le(0, 4), ...le(off, 4), ...n]);
    parts.push(lh); off += lh.length;
  }
  const cd = central.flat();
  const eocd = [...le(0x06054b50, 4), ...le(0, 2), ...le(0, 2), ...le(central.length, 2), ...le(central.length, 2), ...le(cd.length, 4), ...le(off, 4), ...le(0, 2)];
  return Uint8Array.from([...parts.flat(), ...cd, ...eocd]);
}

describe("APK signer (APK Signature Scheme v2)", () => {
  it("signs and verifies an APK, and detects tampering", async () => {
    const key = await A.createAppKey({ commonName: "Test", years: 1 });
    const apk = tinyZip({ "AndroidManifest.xml": "x".repeat(5000), "classes.dex": "dex" });
    const signed = await A.signApk(apk, key);
    const v = await A.verifyApk(signed);
    expect(v.certFingerprint).toBe(key.fingerprint);
    const bad = Uint8Array.from(signed); bad[10] ^= 0xff;
    await expect(A.verifyApk(bad)).rejects.toThrow();
  });
  it("app key files are passphrase-protected and keep the same certificate when reopened", async () => {
    const key = await A.createAppKey({ commonName: "Test", years: 1 });
    const file = await A.protectAppKey(key, "a-long-passphrase");
    expect(file).not.toContain(Buffer.from(key.pkcs8).toString("base64").slice(0, 40));
    const again = await A.unlockAppKey(file, "a-long-passphrase");
    expect(again.fingerprint).toBe(key.fingerprint);
    await expect(A.unlockAppKey(file, "wrong-passphrase!")).rejects.toThrow();
    await expect(A.protectAppKey(key, "short")).rejects.toThrow();
  });
  it("the command-line tool creates a key and signs with it", () => {
    const dir = mkdtempSync(join(tmpdir(), "sign-"));
    const tool = join(__dirname, "..", "tools", "sign-apk.cjs");
    writeFileSync(join(dir, "in.apk"), tinyZip({ "AndroidManifest.xml": "m" }));
    execFileSync("node", [tool, "--create-key", join(dir, "k.smiapp"), "--pass", "correct horse battery"]);
    const out = execFileSync("node", [tool, "--in", join(dir, "in.apk"), "--out", join(dir, "out.apk"), "--key", join(dir, "k.smiapp"), "--pass", "correct horse battery"]).toString();
    expect(out).toMatch(/signer-cert-sha256=[0-9a-f]{64}/);
    expect(readFileSync(join(dir, "out.apk")).length).toBeGreaterThan(200);
    expect(() => execFileSync("node", [tool, "--in", join(dir, "in.apk"), "--out", join(dir, "o2.apk"), "--key", join(dir, "k.smiapp"), "--pass", "wrong wrong wrong"], { stdio: "pipe" })).toThrow();
  });
});
