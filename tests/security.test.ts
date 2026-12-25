import { describe, expect, it } from "vitest";
import { decryptSession, encryptSession } from "../src/security/session-crypto.js";
import { loadConfig } from "../src/config/env.js";

describe("security primitives", () => {
  it("encrypts session values and rejects tampering", () => {
    const envelope = encryptSession("synthetic-session", "this-is-a-long-test-secret");
    expect(decryptSession(envelope, "this-is-a-long-test-secret")).toBe("synthetic-session");
    const parts = envelope.split(".");
    parts[4] = `${parts[4]?.startsWith("A") ? "B" : "A"}${parts[4]?.slice(1)}`;
    expect(() => decryptSession(parts.join("."), "this-is-a-long-test-secret")).toThrow();
    expect(envelope).not.toContain("synthetic-session");
  });

  it("requires strong production secrets and refuses public bind", () => {
    expect(() => loadConfig({ NODE_ENV: "production", AERIS_ADMIN_PASSWORD: "short", AERIS_SESSION_KEY: "secret" })).toThrow();
    expect(() => loadConfig({ NODE_ENV: "production", HOST: "0.0.0.0", AERIS_ADMIN_PASSWORD: "a-strong-password-value", AERIS_SESSION_KEY: "a-strong-session-key" })).toThrow(/loopback-only/);
  });
});
