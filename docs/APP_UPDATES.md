# In-app updates (direct APK installs)

The app checks for a new version **when opened and then at most every 12 hours** (also when it comes back to the foreground). If a newer version exists, a banner appears: **New version X is available - Update now / Later**. "Update now" downloads the APK, verifies its SHA-256, and opens Android's installer (the customer confirms; the first time Android asks to allow installs from SmartManager Loyalty). "Later" hides it for 3 days. **More → App updates** shows the version and has "Check for updates". Data is kept (same package + same signing key).

## How you release an update
1. Make sure the signing secrets exist (`docs/APK_SIGNING.md`): only a signed + apksigner-verified APK is ever released.
2. Push a version tag, e.g. `git tag -a v1.2.0 -m "What's new: ..." && git push origin v1.2.0`. The tag message becomes the update notes.
3. CI builds, signs, and publishes `latest.json` + `SmartManagerLoyalty.apk` to the `ci-release` branch. Phones pick it up within 12 hours (or via "Check for updates").
Normal branch pushes build packages but do **not** release to customers.

## Safety
* The feed and APK can only come from github.com / raw.githubusercontent.com / objects.githubusercontent.com over HTTPS; the APK hash must match the feed; Android refuses the update unless it is signed with the same key as the installed app.
* Only a version code higher than the installed one is offered (CI uses the run number as version code).
* iPhone and the browser preview do not self-update (iOS updates go through TestFlight/App Store).
* Feed URL: `https://raw.githubusercontent.com/SmartManagerCRM/Loyalty/ci-release/latest.json` (build-time override `SMLOYALTY_UPDATE_FEED`, empty disables). The repository must stay public for this to work without credentials.

## Limits
Automatic tests cover the feed rules, the 12-hour schedule, "Later", offline behaviour and error handling. The native download/installer plugin (`AppUpdatePlugin.java`) compiles in CI but has not been run on a real phone: the first real test is installing an older build, then tagging a newer one.
