import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { z } from "zod";

const scrypt = promisify(scryptCallback);
const attempts = new Map<string, { count: number; until: number }>();
const loginSchema = z.object({ password: z.string().min(1) }).strict();

async function passwordDigest(password: string, salt: Buffer): Promise<Buffer> {
  return await scrypt(password, salt, 32) as Buffer;
}

export async function hashPassword(password: string): Promise<string> {
  if (!password) throw new Error("Password must not be empty");
  const salt = randomBytes(16);
  const digest = await passwordDigest(password, salt);
  return `scrypt$${salt.toString("base64url")}$${digest.toString("base64url")}`;
}

export function passwordWarning(password: string): string | undefined {
  if (!password) return undefined;
  if (password.length < 8) return "The admin password is weak; use a longer unique password when possible.";
  if (/^(password|admin|aeris|123456|qwerty)$/i.test(password)) return "The admin password is a commonly guessed value; use a unique password when possible.";
  return undefined;
}

async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, saltText, digestText, extra] = stored.split("$");
  if (scheme !== "scrypt" || !saltText || !digestText || extra !== undefined) return false;
  const expected = Buffer.from(digestText, "base64url");
  const actual = await passwordDigest(password, Buffer.from(saltText, "base64url"));
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

function tokenDigest(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export interface AdminAuthOptions {
  passwordHash: string;
  secureCookie: boolean;
  sessionTtlMs?: number;
  now?: () => number;
}

/** Minimal in-memory admin session manager. Sessions are intentionally invalidated on restart. */
export class AdminAuth {
  private readonly sessions = new Map<string, number>();
  private readonly now: () => number;
  private readonly ttl: number;

  constructor(private readonly options: AdminAuthOptions) {
    this.now = options.now ?? Date.now;
    this.ttl = options.sessionTtlMs ?? 8 * 60 * 60 * 1000;
  }

  async login(ip: string, body: unknown): Promise<{ token: string; expiresAt: number } | undefined> {
    const key = createHash("sha256").update(ip).digest("hex").slice(0, 32);
    const state = attempts.get(key);
    if (state && state.until > this.now() && state.count >= 8) return undefined;
    if (state && state.until <= this.now()) attempts.delete(key);
    if (attempts.size > 10_000) {
      for (const [entry, attempt] of attempts) if (attempt.until <= this.now()) attempts.delete(entry);
      while (attempts.size > 10_000) attempts.delete(attempts.keys().next().value!);
    }
    const parsed = loginSchema.safeParse(body);
    const valid = parsed.success && await verifyPassword(parsed.data.password, this.options.passwordHash);
    if (!valid) {
      const previous = attempts.get(key);
      attempts.set(key, { count: previous?.until && previous.until > this.now() ? previous.count + 1 : 1, until: this.now() + 15 * 60 * 1000 });
      return undefined;
    }
    attempts.delete(key);
    const token = randomBytes(32).toString("base64url");
    const expiresAt = this.now() + this.ttl;
    if (this.sessions.size > 100) {
      for (const [key, expiry] of this.sessions) if (expiry <= this.now()) this.sessions.delete(key);
      while (this.sessions.size > 100) this.sessions.delete(this.sessions.keys().next().value!);
    }
    this.sessions.set(tokenDigest(token), expiresAt);
    return { token, expiresAt };
  }

  isValid(token: string | undefined): boolean {
    if (!token) return false;
    const digest = tokenDigest(token);
    const expiresAt = this.sessions.get(digest);
    if (expiresAt === undefined) return false;
    if (expiresAt <= this.now()) { this.sessions.delete(digest); return false; }
    return true;
  }

  csrfToken(sessionToken: string): string {
    return createHash("sha256").update(`aeris-csrf:${sessionToken}`).digest("base64url");
  }

  verifyCsrf(sessionToken: string, provided: string | undefined): boolean {
    if (!provided) return false;
    const expected = Buffer.from(this.csrfToken(sessionToken));
    const actual = Buffer.from(provided);
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  }

  logout(token: string | undefined): void {
    if (token) this.sessions.delete(tokenDigest(token));
  }

  cookieOptions() {
    return { httpOnly: true, sameSite: "strict" as const, secure: this.options.secureCookie, path: "/", maxAge: Math.floor(this.ttl / 1000) };
  }
}
