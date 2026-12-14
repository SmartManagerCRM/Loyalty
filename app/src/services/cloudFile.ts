import { Capacitor, registerPlugin } from "@capacitor/core";

export interface CloudFilePort {
  /** true only where a system "save as" picker with persistent access exists (Android). Elsewhere the share sheet is used. */
  readonly supported: boolean;
  pick(suggestedName: string): Promise<{ uri: string; name: string } | null>;
  write(uri: string, text: string): Promise<void>;
  read(uri: string): Promise<string>;
  forget(uri: string): Promise<void>;
}

interface Native {
  create(o: { name: string }): Promise<{ cancelled: boolean; uri?: string; name?: string }>;
  write(o: { uri: string; text: string }): Promise<void>;
  read(o: { uri: string }): Promise<{ text: string }>;
  forget(o: { uri: string }): Promise<void>;
}

export function createCloudFile(): CloudFilePort {
  if (Capacitor.getPlatform() !== "android") {
    return { supported: false, pick: async () => null, write: async () => { throw new Error("unsupported"); }, read: async () => { throw new Error("unsupported"); }, forget: async () => undefined };
  }
  const n = registerPlugin<Native>("CloudFile");
  return {
    supported: true,
    async pick(name) {
      const r = await n.create({ name });
      return r.cancelled || !r.uri ? null : { uri: r.uri, name: r.name ?? name };
    },
    write: (uri, text) => n.write({ uri, text }),
    read: async (uri) => (await n.read({ uri })).text,
    forget: (uri) => n.forget({ uri }),
  };
}
