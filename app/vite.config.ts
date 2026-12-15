import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Trusted license-verification PUBLIC keys are compiled into the app.
 * Source: $SMLOYALTY_TRUSTED_KEYS_FILE if set, otherwise app/trusted-keys.json.
 * The private signing key never exists in this project.
 */
function loadTrustedKeys(): unknown[] {
  const file = process.env.SMLOYALTY_TRUSTED_KEYS_FILE ?? resolve(__dirname, "trusted-keys.json");
  if (!existsSync(file)) return [];
  const keys = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>[];
  for (const k of keys) {
    if (typeof k.keyId !== "string" || typeof k.publicKey !== "string") throw new Error(`Invalid trusted key entry in ${file}`);
    if (Object.keys(k).some((n) => /priv|secret|seed/i.test(n))) throw new Error(`Refusing to embed key material that looks private in ${file}`);
  }
  return keys;
}

/**
 * Account / trial / payments backend. Compiled in at build time:
 *   SMLOYALTY_ACTIVATION_URL  overrides app/access.config.json (set it to an empty string to build WITHOUT the backend: offline license only)
 *   SMLOYALTY_ACTIVATION_PUBLIC_KEY_FILE  overrides app/activation-public-key.pem (PUBLIC key that verifies signed entitlements)
 */
function loadAccessConfig() {
  const cfg = JSON.parse(readFileSync(resolve(__dirname, "access.config.json"), "utf8")) as { activationUrl: string; productId: string };
  const url = process.env.SMLOYALTY_ACTIVATION_URL ?? cfg.activationUrl;
  const pemFile = process.env.SMLOYALTY_ACTIVATION_PUBLIC_KEY_FILE ?? resolve(__dirname, "activation-public-key.pem");
  const pem = existsSync(pemFile) ? readFileSync(pemFile, "utf8") : "";
  if (/PRIVATE/.test(pem)) throw new Error(`Refusing to embed ${pemFile}: it contains a PRIVATE key`);
  return { activationUrl: url, productId: process.env.SMLOYALTY_PRODUCT_ID ?? cfg.productId, publicKeyPems: pem ? [pem] : [] };
}

export default defineConfig({
  plugins: [
    react(),
    {
      // The CSP only allows network access to the one configured activation backend (never wildcard).
      name: "csp-connect-src",
      transformIndexHtml(html: string) {
        const url = loadAccessConfig().activationUrl;
        let origin = "";
        try { origin = url ? new URL(url).origin : ""; } catch { origin = ""; }
        return html.replace("connect-src 'self' blob: data:", `connect-src 'self' blob: data:${origin ? " " + origin : ""}`);
      },
    },
  ],
  base: "./",
  define: { __TRUSTED_KEYS__: JSON.stringify(loadTrustedKeys()), __APP_VERSION__: JSON.stringify("1.1.0"), __ACCESS_CONFIG__: JSON.stringify(loadAccessConfig()), __UPDATE_FEED_URL__: JSON.stringify(process.env.SMLOYALTY_UPDATE_FEED ?? "https://raw.githubusercontent.com/SmartManagerCRM/Loyalty/ci-release/latest.json") },
  build: { target: "es2020", sourcemap: false, chunkSizeWarningLimit: 1200 },
  server: { host: true },
  test: { include: ["src/tests/**/*.test.ts"], environment: "node", testTimeout: 30000 },
});
