import { afterEach, describe, expect, it } from "vitest";
import { AdminAuth, hashPassword } from "../src/api/auth.js";
import { createServer } from "../src/api/server.js";
import { AgentEngine } from "../src/engine/agent.js";
import { MockGateway } from "../src/gateway/mock.js";
import { resolve } from "node:path";
import { existsSync } from "node:fs";

describe("admin API session auth", () => {
  let close: (() => Promise<void>) | undefined;
  afterEach(async () => { await close?.(); close = undefined; });

  it("requires login, protects state and exposes kill switch using HttpOnly session", async () => {
    const gateway = new MockGateway();
    const agent = new AgentEngine(gateway, { decide: async () => ({ action: "IGNORE", reason: "test" }) });
    await agent.start();
    const auth = new AdminAuth({ passwordHash: await hashPassword("a-test-password-with-good-length"), secureCookie: false });
    const app = await createServer(agent, { auth, host: "127.0.0.1", port: 0, dashboardDir: resolve("dist/dashboard") });
    close = async () => { await app.close(); await agent.stop(); };

    expect((await app.inject({ method: "GET", url: "/api/status" })).statusCode).toBe(401);
    const login = await app.inject({ method: "POST", url: "/api/auth/login", payload: { password: "a-test-password-with-good-length" } });
    expect(login.statusCode).toBe(200);
    const cookieHeader = login.headers["set-cookie"];
    const rawCookie = Array.isArray(cookieHeader) ? cookieHeader[0] : cookieHeader;
    expect(rawCookie).toContain("HttpOnly");
    const cookie = rawCookie?.split(";")[0];
    const session = await app.inject({ method: "GET", url: "/api/auth/session", headers: { cookie } });
    const csrf = session.json().csrfToken as string;
    const denied = await app.inject({ method: "POST", url: "/api/agent/start", headers: { cookie, origin: "https://attacker.invalid" } });
    expect(denied.statusCode).toBe(403);
    const killed = await app.inject({ method: "POST", url: "/api/agent/kill", headers: { cookie, origin: "http://localhost:80", "x-aeris-csrf": csrf, host: "localhost:80" } });
    expect(killed.statusCode).toBe(200);
    expect(agent.getStatus().killed).toBe(true);
    const html = await app.inject({ method: "GET", url: "/" });
    expect(html.statusCode).toBe(200);
    expect(html.body).toContain("Aeris");
    const serviceWorker = await app.inject({ method: "GET", url: "/sw.js" });
    expect(serviceWorker.statusCode).toBe(200);
    const manifest = await app.inject({ method: "GET", url: "/manifest.webmanifest" });
    expect(manifest.statusCode).toBe(200);
    const { readdir } = await import("node:fs/promises");
    const assets = await readdir(resolve("dist/dashboard/assets"));
    const bundle = assets.find((name) => name.endsWith(".js"));
    expect(bundle && existsSync(resolve("dist/dashboard/assets", bundle))).toBe(true);
    const script = await app.inject({ method: "GET", url: `/assets/${bundle}` });
    expect(script.statusCode).toBe(200);
  });
});
