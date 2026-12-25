import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";

const VERSION = "v1";
const KEY_BYTES = 32;

function deriveKey(secret: string, salt: Buffer): Buffer {
  if (secret.length < 16) throw new Error("Session encryption secret must be at least 16 characters");
  return scryptSync(secret, salt, KEY_BYTES);
}

/** AES-256-GCM envelope. The caller must keep `secret` outside the data directory. */
export function encryptSession(plaintext: string, secret: string): string {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", deriveKey(secret, salt), iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return [VERSION, salt, iv, cipher.getAuthTag(), ciphertext].map((part) =>
    typeof part === "string" ? part : part.toString("base64url"),
  ).join(".");
}

export function decryptSession(envelope: string, secret: string): string {
  const [version, saltText, ivText, tagText, ciphertextText, ...extra] = envelope.split(".");
  if (version !== VERSION || !saltText || !ivText || !tagText || !ciphertextText || extra.length) {
    throw new Error("Invalid session envelope");
  }
  const decipher = createDecipheriv("aes-256-gcm", deriveKey(secret, Buffer.from(saltText, "base64url")), Buffer.from(ivText, "base64url"));
  decipher.setAuthTag(Buffer.from(tagText, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(ciphertextText, "base64url")), decipher.final()]).toString("utf8");
}

