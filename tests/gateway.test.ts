import { describe, expect, it } from "vitest";
import { ZaloJsGateway } from "../src/gateway/zalo.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

describe("ZCA adapter safe offline behavior", () => {
  it("fails closed without a session and reports restorable session absent", async () => {
    const dir = mkdtempSync(join(tmpdir(), "aeris-zalo-"));
    try {
      const gateway = new ZaloJsGateway({ sessionFile: join(dir, "session.enc"), encryptionKey: "test-secret-that-is-long" });
      expect(await gateway.restoreSession()).toBe(false);
      await expect(gateway.start()).rejects.toThrow(/not authenticated/);
      await expect(gateway.getGroups()).rejects.toThrow(/not authenticated/);
      await expect(gateway.send({ groupId: "g", text: "no", idempotencyKey: "test" })).rejects.toThrow(/not connected/);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});
