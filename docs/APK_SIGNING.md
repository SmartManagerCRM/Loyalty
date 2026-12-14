# Signing the APK through GitHub

An APK must be signed to be installed *and updated*. The workflow does it for you **when you add two GitHub secrets**; otherwise it falls back to a debug-signed APK (installs fine, but each build has a *different* debug key, so a new build cannot update an older install - Android says "App not installed"; use it for testing only).

## One time
1. Create an app key (or reuse your SmartManager Installments `.smiapp` file - the format is the same, and then both apps share one publisher certificate):
```bash
node license-manager/tools/sign-apk.cjs --create-key loyalty.smiapp --pass "a long passphrase (10+ chars)"
```
Keep `loyalty.smiapp` and the passphrase safe and **never lose them**: every future update must be signed with the same key.
2. GitHub → repository → Settings → Secrets and variables → Actions → New repository secret:
   * `SMI_APP_KEY_FILE` = the full text of the `.smiapp` file
   * `SMI_APP_KEY_PASSPHRASE` = its passphrase
3. Run **Build Android app**. The package's `SmartManagerLoyalty.apk` is then the release APK signed with your key and verified by Android's `apksigner`. `SIGNING_STATUS.txt` in the package says which one you got.

Google Play needs an `.aab` signed with an *upload* key; the existing `ANDROID_KEYSTORE_*` secrets still build a Gradle-signed bundle for that.
The workflow also self-tests the signer on every run with a throwaway key.
