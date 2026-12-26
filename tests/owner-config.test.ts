import { describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defaultOwnerConfig, OwnerConfigManager } from "../src/config/owner.js";

describe("owner dashboard configuration", () => {
  it("redacts credentials and persists only editable settings", async () => {
    const dir = mkdtempSync(join(tmpdir(), "aeris-owner-"));
    const file = join(dir, "owner-config.json");
    try {
      const manager = new OwnerConfigManager(defaultOwnerConfig({ aiEnabled: true, allowExternalAi: true, groqModel: "openai/gpt-oss-20b", groqConfigured: true }), file, { geminiConfigured: false, groqConfigured: true });
      const updated = await manager.update({ provider: "groq", model: "openai/gpt-oss-20b", safeMode: false, budgets: { dailyRequests: 12 }, instructions: "Answer briefly." });
      expect(updated.credentials).toEqual({ geminiConfigured: false, groqConfigured: true });
      expect(JSON.stringify(updated)).not.toContain("api_key");
      expect(JSON.stringify(updated)).not.toContain("secret");
      const stored = readFileSync(file, "utf8");
      expect(stored).toContain("Answer briefly.");
      expect(stored).not.toContain("GROQ_API_KEY");
      expect(stored).not.toContain("api_key");
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it("rejects unsafe delay ranges and unknown fields", async () => {
    const manager = new OwnerConfigManager(defaultOwnerConfig({}));
    await expect(manager.update({ delays: { minMs: 200, maxMs: 100 } })).rejects.toThrow("invalid_owner_config");
    await expect(manager.update({ credentials: { groqApiKey: "plaintext" } })).rejects.toThrow("invalid_owner_config");
  });
});
