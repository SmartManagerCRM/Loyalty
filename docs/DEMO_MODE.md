# Demo mode and welcome screen (v1.2)

A fresh install opens a **welcome screen** in Arabic / French / English (language chips at the top) with two choices:
* **Explore the demo** - a fully populated fictional café (24 customers in every status, ~100+ purchases over five months, rewards, an offer, redemptions, follow-ups, upcoming birthdays). Works offline, no account.
* **Start free trial** (or **Get started** in builds without accounts) - the normal flow: setup wizard, 7-day trial, sign-in by e-mail, upgrade.

## How the demo is isolated
* Its own database (`smartmanager_loyalty_demo` on the phone) with its own services; the real business, license, account, trial, backups, cloud backup and assistant are never touched or started.
* The 7-day trial starts only when the owner chooses the real app, not by looking at the welcome screen or the demo.
* Nothing is ever sent: WhatsApp / SMS / e-mail buttons only show a "demo: nothing is sent" message. Backup, License and App-update screens are hidden in the demo; the AI assistant is not offered in the demo.
* A permanent **Demo** bar shows: Start free trial, Reset demo (back to the original sample data) and Exit demo (back to the welcome screen).
* Existing customers who update from 1.0.x / 1.1.x (business already set up, or an active license) go straight to their app and never see the welcome screen.

## Sign in / Sign out on the dashboard
The dashboard header has a **Sign in** button (opens Account & plan) or, when signed in, **Sign out** (asks first; business data is never touched). In the demo, Sign in leaves the demo for the real app. Hidden in builds without the account backend.

## Not done
The demo has no AI assistant (the assistant is tied to a registered installation); tested in automation (seed content, determinism, reset, isolation, per-language seeding) and in a browser preview; not run on a physical phone.
