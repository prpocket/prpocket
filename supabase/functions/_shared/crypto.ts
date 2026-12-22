// Web APIs only, so this runs in Deno (edge functions) and Node (tests).
const enc = new TextEncoder();

export const base64url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

const fromBase64 = (text: string): Uint8Array<ArrayBuffer> => {
  const raw = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
};

export const randomToken = (): string => base64url(crypto.getRandomValues(new Uint8Array(32)));

export const sha256 = async (text: string): Promise<string> =>
  base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(text))));

/** AES-GCM with a 32-byte base64 key. `owner` is bound in, so a row can't be moved to another user. */
export async function makeSealer(keyBase64: string) {
  const raw = fromBase64(keyBase64.trim());
  if (raw.length !== 32) throw new Error("TOKEN_ENCRYPTION_KEY must be 32 bytes, base64 encoded");
  const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
  return {
    async seal(plain: string, owner: string): Promise<string> {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(owner) }, key, enc.encode(plain));
      return `${base64url(iv)}.${base64url(new Uint8Array(data))}`;
    },
    async open(sealed: string, owner: string): Promise<string> {
      const [iv, data] = sealed.split(".");
      const plain = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: fromBase64(iv), additionalData: enc.encode(owner) },
        key,
        fromBase64(data),
      );
      return new TextDecoder().decode(plain);
    },
  };
}
export type Sealer = Awaited<ReturnType<typeof makeSealer>>;
