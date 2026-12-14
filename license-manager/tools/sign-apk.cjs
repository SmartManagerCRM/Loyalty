#!/usr/bin/env node
// Sign an unsigned release APK (APK Signature Scheme v2) with YOUR app key. Used by the GitHub workflow; also usable by hand:
//   node license-manager/tools/sign-apk.cjs --in unsigned.apk --out signed.apk --key my.smiapp --pass "..."
//   node license-manager/tools/sign-apk.cjs --create-key my.smiapp --pass "..."      (makes a NEW app key file; keep it safe, reuse it for every release)
//   node license-manager/tools/sign-apk.cjs --in a.apk --out b.apk --throwaway        (CI self-test only; the result is not for customers)
// The .smiapp format is the same one used by the SmartManager Installments License Manager, so the same key file can be reused.
'use strict';
const fs = require('fs');
const A = require('../apk-signer.cjs');
const args = Object.fromEntries(process.argv.slice(2).map((a, i, all) => a.startsWith('--') ? [a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true] : []).filter((x) => x.length));
(async () => {
  const pass = args.pass || process.env.SMI_APP_KEY_PASS;
  if (args['create-key']) {
    if (!pass || pass.length < 10) throw new Error('give a passphrase of at least 10 characters with --pass');
    if (fs.existsSync(args['create-key'])) throw new Error('refusing to overwrite an existing key file');
    const key = await A.createAppKey({ commonName: 'SmartManager Loyalty', years: 30 });
    fs.writeFileSync(args['create-key'], await A.protectAppKey(key, pass), { mode: 0o600 });
    console.log(`created ${args['create-key']}  certificate-sha256=${key.fingerprint}\nKeep this file and its passphrase safe: every future update must be signed with it.`);
    return;
  }
  if (!args.in || !args.out) throw new Error('usage: sign-apk.cjs --in unsigned.apk --out signed.apk (--key file.smiapp --pass "..." | --throwaway)');
  const key = args.throwaway ? await A.createAppKey({ commonName: 'CI throwaway', years: 1 }) : await A.unlockAppKey(fs.readFileSync(args.key, 'utf8'), pass);
  const signed = await A.signApk(new Uint8Array(fs.readFileSync(args.in)), key);
  const check = await A.verifyApk(signed);
  fs.writeFileSync(args.out, signed);
  console.log(`signed ${args.out}  size=${signed.length}  sha256=${A.hex(await A.sha256(signed))}  signer-cert-sha256=${check.certFingerprint}`);
})().catch((e) => { console.error('ERROR: ' + e.message); process.exit(1); });
