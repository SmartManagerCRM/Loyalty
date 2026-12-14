# Automatic and cloud backup (v1.1.0)

**More → Backup & restore → Automatic & cloud backup**

* **Automatic**: while the app is open, an encrypted backup is made once a day and 10 minutes after you change data (no background service, so a phone where the app is never opened makes none). The last 7 copies are kept on the phone (app folder `Android/data/com.smartmanager.loyalty/files/backups`). Each file is read back and verified before it counts as successful; failures are shown in the history.
* **Recovery key**: backups are encrypted (AES-256-GCM, PBKDF2) with a random key shown once; it is kept in the phone's secure storage. **Write it down**: without it nobody, including us, can open the backups. To restore on a new phone use Restore and type this key as the passphrase.
* **Connect Drive / Dropbox / OneDrive (Android)**: you pick a file location once in Android's system picker (choose Google Drive, Dropbox or OneDrive there; the app must be installed). The app keeps that file up to date. It never sees your cloud login. This is the same "connect a cloud file" approach as the Installments app.
* **Send a copy to…** (Android and iPhone): opens the share sheet - Files/iCloud Drive/Drive/Dropbox/OneDrive/e-mail. On iPhone this is the way to get a copy off the phone (the system file picker integration is Android-only for now).

## Honest limits
Tested in automation with fake storage (encryption, verify-after-write, rotation, failure handling, restart). The Android picker plugin (`CloudFilePlugin.java`) compiles in CI but **was not run on a real phone or against real Drive/Dropbox/OneDrive**. Some cloud providers do not keep write access after a restart: if a backup fails the app tells you; reconnect. There is no direct OAuth sign-in to a cloud account (that would need developer registrations with each provider).
