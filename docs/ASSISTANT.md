# Business AI assistant (v1.1.0)

A sparkle button (bottom-right on every screen, above the + button) opens a chat. It answers questions such as "who is at risk?", "who can redeem a reward?", "total sales this month?" in Arabic, French or English.

* **Read-only**: it can look things up and calculate; it cannot change data or send messages.
* **How it works**: the app sends the question to the shared backend's `/v1/assistant/chat` (Cloudflare Workers AI, free tier, daily limit per installation). The model asks for a tool; the app runs it **on the phone** and sends back only the small result (clipped to 6,000 characters). The tool list and system prompt are fixed on the server per product.
* **Privacy**: before first use the app shows a consent screen explaining that questions and the customer details needed to answer (names, points) leave the phone for that request. The whole database is never uploaded. Conversation history is kept in memory only.
* **Errors shown kindly**: no internet, daily limit, assistant busy, not configured.

Tools: business summary, search customer, customer details, customers by status, rewards ready, follow-ups due, birthdays, sales between dates, top customers, rewards and offers, calculator.

Requires the updated backend (`docs/BACKEND_DEPLOY.md`) and the Workers AI binding. **Voice**: on Android the microphone button opens Android's own speech-recognition screen (free, Arabic/French/English, no extra permission in this app); the recognised text is sent as the question. Needs a speech-recognition app on the phone (Google is on most). Not available on iPhone/browser yet. The voice plugin (`SpeechPlugin.java`) compiles in CI but has not been run on a real phone.
Tested in automation: agent loop (bounded to 5 steps), every tool against a real database, the real Worker route with a fake AI. Not tested with the real model.
