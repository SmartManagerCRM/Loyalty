// Generates the entitlement signing key pair OFFLINE (ECDSA P-256).
//   node tools/keygen.mjs
// Private key (base64 PKCS#8) -> `wrangler secret put ENTITLEMENT_SIGNING_KEY`. NEVER commit or share it.
// Public key (PEM)            -> app/activation-public-key.pem (it is public, it is compiled into the app).
// Only needed for a NEW deployment: an existing Worker (e.g. the Installments one) already has its key.
import { webcrypto as crypto } from 'node:crypto';
const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const priv = Buffer.from(await crypto.subtle.exportKey('pkcs8', kp.privateKey)).toString('base64');
const spki = Buffer.from(await crypto.subtle.exportKey('spki', kp.publicKey)).toString('base64');
console.log('=== PRIVATE (secret) ENTITLEMENT_SIGNING_KEY ===\n' + priv + '\n');
console.log('=== PUBLIC key (PEM) ===\n-----BEGIN PUBLIC KEY-----\n' + spki.match(/.{1,64}/g).join('\n') + '\n-----END PUBLIC KEY-----');
