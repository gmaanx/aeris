import Fastify, { type FastifyInstance } from "fastify";
import cookie from "@fastify/cookie";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import { z } from "zod";
import type { AgentEngine } from "../engine/agent.js";
import type { GroupRepository } from "../database/store.js";
import { AdminAuth } from "./auth.js";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

export async function createServer(agent: AgentEngine, options: { auth: AdminAuth; host: string; port: number; groups?: GroupRepository; dashboardDir?: string }): Promise<FastifyInstance> {
  const app = Fastify({ logger: true, bodyLimit: 32 * 1024, trustProxy: false });
  app.log.info({ dashboardDir: options.dashboardDir ?? "dashboard" }, "dashboard root");
  await app.register(cookie);
  await app.register(helmet, { contentSecurityPolicy: { directives: { defaultSrc: ["'self'"], objectSrc: ["'none'"], baseUri: ["'self'"] } } });
  await app.register(rateLimit, { max: 120, timeWindow: "1 minute" });
  app.post("/api/auth/login", async (request, reply) => {
    const session = await options.auth.login(request.ip, request.body);
    if (!session) return reply.code(401).send({ error: "invalid_credentials_or_rate_limited" });
    reply.setCookie("aeris_session", session.token, options.auth.cookieOptions());
    return { ok: true, expiresAt: session.expiresAt };
  });
  app.post("/api/auth/logout", async (request, reply) => {
    const token = request.cookies.aeris_session;
    options.auth.logout(token);
    reply.clearCookie("aeris_session", { path: "/" });
    return { ok: true };
  });
  app.get("/api/auth/session", async (request, reply) => {
    if (!options.auth.isValid(request.cookies.aeris_session)) return reply.code(401).send({ error: "unauthorized" });
    return { authenticated: true };
  });
  app.addHook("onRequest", async (request, reply) => {
    if (request.url === "/api/health" || request.url === "/api/auth/login" || request.url === "/api/auth/logout" || request.url === "/api/auth/session"
      || request.url === "/" || ["/app.js", "/style.css", "/manifest.webmanifest", "/sw.js", "/icon.svg"].includes(request.url)
      || request.url.startsWith("/assets/") || request.url === "/sw.js" || request.url === "/manifest.webmanifest" || request.url === "/icon.svg") return;
    if (!options.auth.isValid(request.cookies.aeris_session)) return reply.code(401).send({ error: "unauthorized" });
    if (request.method !== "GET" && request.headers.origin && request.headers.origin !== `http://${options.host}:${options.port}` && request.headers.origin !== `https://${options.host}:${options.port}`) {
      return reply.code(403).send({ error: "origin_rejected" });
    }
  });

  app.get("/api/health", async () => ({ ok: true }));
  app.get("/manifest.webmanifest", async (_request, reply) => {
    try { return reply.type("application/manifest+json; charset=utf-8").send(await readFile(resolve(options.dashboardDir ?? "dashboard", "manifest.webmanifest"), "utf8")); }
    catch { return reply.code(404).send({ error: "not_found" }); }
  });
  app.get("/icon.svg", async (_request, reply) => {
    try { return reply.type("image/svg+xml").send(await readFile(resolve(options.dashboardDir ?? "dashboard", "icon.svg"), "utf8")); }
    catch { return reply.code(404).send({ error: "not_found" }); }
  });
  app.get("/sw.js", async (_request, reply) => {
    try { return reply.type("text/javascript; charset=utf-8").send(await readFile(resolve(options.dashboardDir ?? "dashboard", "sw.js"), "utf8")); }
    catch { return reply.code(404).send({ error: "not_found" }); }
  });
  app.get<{ Params: { asset: string } }>("/:asset", async (request, reply) => {
    const asset = request.params.asset;
    const allowed = new Set(["app.js", "style.css", "manifest.webmanifest", "sw.js", "icon.svg"]);
    if (!allowed.has(asset)) return reply.code(404).send({ error: "not_found" });
    const types: Record<string, string> = { "app.js": "text/javascript", "style.css": "text/css", "manifest.webmanifest": "application/manifest+json", "sw.js": "text/javascript", "icon.svg": "image/svg+xml" };
    const root = resolve(options.dashboardDir ?? "dashboard");
    try {
      const content = await readFile(resolve(root, asset), "utf8").catch(async () => await readFile(resolve(root, "assets", asset), "utf8"));
      return reply.type(`${types[asset]}; charset=utf-8`).send(content);
    } catch { return reply.code(404).send({ error: "not_found" }); }
  });
  app.get("/", async (_request, reply) => {
    try {
      const html = await readFile(resolve(options.dashboardDir ?? "dashboard", "index.html"), "utf8");
      const script = html.match(/<script[^>]+src="([^"]+)"/)?.[1];
      const stylesheet = html.match(/<link[^>]+href="([^"]+\.css)"/)?.[1];
      const manifest = html.match(/<link[^>]+href="([^"]+\.webmanifest)"/)?.[1];
      const icon = html.match(/<link[^>]+href="([^"]+\.svg)"/)?.[1];
      const base = options.dashboardDir ?? "dashboard";
      const inject = async (url: string | undefined, type: string) => {
        if (!url) return "";
        const file = url.startsWith("/assets/") ? resolve(base, url.slice(1)) : url.startsWith("/") ? resolve(base, "assets", url.slice(1)) : resolve(base, url);
        const data = await readFile(file, "utf8");
        return type === "script" ? `<script type="module">${data.replace(/<\/script/gi, "<\\/script")}</script>`
          : type === "style" ? `<style>${data.replace(/<\/style/gi, "<\\/style")}</style>` : "";
      };
      const inlined = html.replace(/<script[^>]+src="[^"]+"[^>]*><\/script>/, await inject(script, "script"))
        .replace(/<link[^>]+href="[^"]+\.css"[^>]*>/, await inject(stylesheet, "style"))
        .replace(/<link[^>]+href="[^"]+\.webmanifest"[^>]*>/, manifest ? '<link rel="manifest" href="/manifest.webmanifest">' : "")
        .replace(/<link[^>]+href="[^"]+\.svg"[^>]*>/, icon ? `<link rel="icon" href="/assets/${icon.split("/").pop()}">` : "");
      return reply.type("text/html; charset=utf-8").send(inlined);
    }
    catch { return reply.code(503).type("text/plain").send("Aeris dashboard is not built yet"); }
  });
  app.get<{ Params: { asset: string } }>("/assets/:asset", async (request, reply) => {
    const asset = request.params.asset;
    if (!/^[a-zA-Z0-9._-]+\.(?:webmanifest|svg|js|css)$/.test(asset)) return reply.code(404).send({ error: "not_found" });
    const contentType = asset.endsWith("webmanifest") ? "application/manifest+json" : asset.endsWith("svg") ? "image/svg+xml" : asset.endsWith("css") ? "text/css" : "text/javascript";
    try { return reply.type(`${contentType}; charset=utf-8`).send(await readFile(resolve(options.dashboardDir ?? "dashboard", "assets", asset), "utf8")); }
    catch { return reply.code(404).send({ error: "not_found" }); }
  });
  app.get("/api/status", async () => ({ agent: agent.getStatus(), gateway: "mock-or-configured", aiEnabled: false }));
  app.post("/api/agent/start", async (_request, reply) => {
    if (!agent.getStatus().connected) return reply.code(409).send({ error: "gateway_disconnected" });
    agent.setGlobal(true);
    return reply.send({ ok: true, agent: agent.getStatus() });
  });
  app.post("/api/agent/pause", async (_request, reply) => {
    agent.setGlobal(false);
    return reply.send({ ok: true, agent: agent.getStatus() });
  });
  app.post("/api/agent/kill", async (_request, reply) => {
    agent.kill();
    return reply.send({ ok: true, agent: agent.getStatus() });
  });
  app.get("/api/groups", async () => ({ groups: options.groups?.list() ?? agent.listGroups() }));
  app.patch("/api/groups/:id", async (request, reply) => {
    const params = z.object({ id: z.string().min(1).max(256) }).safeParse(request.params);
    const body = z.object({ name: z.string().max(512).optional(), mode: z.enum(["OFF", "MONITOR", "MENTION", "SMART", "APPROVAL", "RULE"]).optional(), enabled: z.boolean().optional(), externalAiAllowed: z.boolean().optional() }).strict().safeParse(request.body);
    if (!params.success || !body.success || Object.keys(body.data).length === 0) return reply.code(400).send({ error: "invalid_request" });
    const previous = agent.getGroup(params.data.id) ?? options.groups?.get(params.data.id);
    if (!previous) return reply.code(404).send({ error: "group_not_found" });
    const updated = {
      id: previous.id,
      name: body.data.name ?? previous.name,
      mode: body.data.mode ?? previous.mode,
      enabled: body.data.enabled ?? previous.enabled,
      externalAiAllowed: body.data.externalAiAllowed ?? previous.externalAiAllowed,
      revision: previous.revision,
    };
    const saved = options.groups?.upsert(updated) ?? updated;
    agent.setGroup(saved);
    return { group: agent.getGroup(params.data.id) };
  });
  app.setErrorHandler((error, _request, reply) => {
    app.log.error({ err: error }, "request failed");
    return reply.code(500).send({ error: "internal_error" });
  });
  await app.listen({ host: options.host, port: options.port });
  return app;
}
