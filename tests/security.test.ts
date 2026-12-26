import { describe, expect, it } from "vitest";
import { decryptSession, encryptSession } from "../src/security/session-crypto.js";
import { loadConfig } from "../src/config/env.js";
import { AdminAuth, hashPassword, passwordWarning } from "../src/api/auth.js";
import { ZaloJsGateway } from "../src/gateway/zalo.js";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

describe("security primitives", () => {
  it("encrypts session values and rejects tampering", () => {
    const envelope = encryptSession("synthetic-session", "this-is-a-long-test-secret");
    expect(decryptSession(envelope, "this-is-a-long-test-secret")).toBe("synthetic-session");
    const parts = envelope.split(".");
    parts[4] = `${parts[4]?.startsWith("A") ? "B" : "A"}${parts[4]?.slice(1)}`;
    expect(() => decryptSession(parts.join("."), "this-is-a-long-test-secret")).toThrow();
    expect(envelope).not.toContain("synthetic-session");
    expect(() => decryptSession(envelope, "a-different-long-secret")).toThrow();
    expect(() => decryptSession(`${envelope}.extra`, "this-is-a-long-test-secret")).toThrow(/Invalid session envelope/);
  });

  it("expires admin sessions and invalidates them on logout", async () => {
    let now = 10_000;
    const auth = new AdminAuth({
       passwordHash: await hashPassword("p@ss!"),
      secureCookie: false,
      sessionTtlMs: 100,
      now: () => now,
    });
    const session = await auth.login("127.0.0.1", { password: "p@ss!" });
    expect(session && auth.isValid(session.token)).toBe(true);
    expect(auth.cookieOptions().maxAge).toBe(0);
    now = 10_101;
    expect(auth.isValid(session?.token)).toBe(false);
    const second = await auth.login("127.0.0.1", { password: "p@ss!" });
    expect(second).toBeDefined();
    auth.logout(second?.token);
    expect(auth.isValid(second?.token)).toBe(false);
  });

  it("fails closed when an encrypted persisted session is corrupt", async () => {
    const dir = mkdtempSync(join(tmpdir(), "aeris-session-"));
    const file = join(dir, "session.enc");
    try {
      writeFileSync(file, encryptSession(JSON.stringify({ cookie: null }), "test-secret-that-is-long"), { mode: 0o600 });
      const gateway = new ZaloJsGateway({ sessionFile: file, encryptionKey: "test-secret-that-is-long" });
      expect(await gateway.restoreSession()).toBe(false);
      expect(gateway.getConnectionState()).toBe("SESSION_EXPIRED");
      expect(gateway.getConnectionError()).toMatch(/invalid or expired/i);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("accepts short and special-character passwords but rejects empty passwords", async () => {
    const hash = await hashPassword("!a=#$");
    const auth = new AdminAuth({ passwordHash: hash, secureCookie: false });
    expect(await auth.login("127.0.0.1", { password: "!a=#$" })).toBeDefined();
    await expect(hashPassword("")).rejects.toThrow(/not be empty/);
    expect(passwordWarning("x")).toMatch(/weak/i);
  });

  it("requires a non-empty production password and refuses public bind", () => {
    expect(() => loadConfig({ NODE_ENV: "production", AERIS_ADMIN_PASSWORD: "", AERIS_SESSION_KEY: "secret" })).toThrow(/not be empty/);
    expect(() => loadConfig({ NODE_ENV: "production", HOST: "0.0.0.0", AERIS_ADMIN_PASSWORD: "short", AERIS_SESSION_KEY: "a-strong-session-key" })).toThrow(/loopback-only/);
  });
});
