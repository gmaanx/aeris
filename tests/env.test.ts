import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadEnvironmentFile, loadConfig } from "../src/config/env.js";

describe("configuration loading", () => {
  const keys = ["AERIS_GATEWAY", "HOST", "PORT", "NODE_ENV", "AERIS_ADMIN_PASSWORD"];
  const old = new Map(keys.map((key) => [key, process.env[key]]));
  afterEach(() => { for (const key of keys) { const value = old.get(key); if (value === undefined) delete process.env[key]; else process.env[key] = value; } });
  it("loads values from .env without replacing pre-existing process env", async () => {
    const dir = mkdtempSync(join(tmpdir(), "aeris-env-"));
    const file = join(dir, ".env");
    try {
      writeFileSync(file, "AERIS_GATEWAY=zalo\nHOST=127.0.0.1\nPORT=4400\n");
      delete process.env.AERIS_GATEWAY;
      process.env.PORT = "4500";
      await loadEnvironmentFile(file);
      expect(loadConfig().AERIS_GATEWAY).toBe("zalo");
      expect(loadConfig().PORT).toBe(4500);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});
