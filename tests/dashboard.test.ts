import { describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

describe("mobile dashboard artifacts", () => {
  it("contains accessible controls and avoids service-worker caching of APIs", async () => {
    const html = await readFile(resolve("dashboard/index.html"), "utf8");
    const sw = await readFile(resolve("dashboard/public/sw.js"), "utf8");
    expect(html).toContain("Kill switch");
    expect(html).toContain("Connection");
    expect(html).toContain("Approval inbox");
    expect(sw).toContain("url.pathname.startsWith('/api/')");
  });
});
