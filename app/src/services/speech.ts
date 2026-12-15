import { Capacitor, registerPlugin } from "@capacitor/core";

interface Native { listen(o: { language: string; prompt: string }): Promise<{ text: string }> }

export type SpeechResult = { ok: true; text: string } | { ok: false; error: "unsupported" | "no_recognizer" };

/** Voice input via Android's own speech-recognition screen (Arabic / French / English). Returns "" if the user cancelled. */
export function voiceSupported(): boolean {
  return Capacitor.getPlatform() === "android";
}
export async function listen(language: string, prompt: string): Promise<SpeechResult> {
  if (!voiceSupported()) return { ok: false, error: "unsupported" };
  const tag = language === "ar" ? "ar-SA" : language === "fr" ? "fr-FR" : "en-US";
  try {
    const r = await registerPlugin<Native>("Speech").listen({ language: tag, prompt });
    return { ok: true, text: (r.text ?? "").trim() };
  } catch {
    return { ok: false, error: "no_recognizer" };
  }
}
