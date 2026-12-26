import Fastify, { type FastifyInstance } from "fastify";
import cookie from "@fastify/cookie";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import { z } from "zod";
import type { AgentEngine } from "../engine/agent.js";
import type { DurableMessageRepository, GroupRepository } from "../database/store.js";
import { AdminAuth } from "./auth.js";
import type { ZaloGateway } from "../gateway/interface.js";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import os from "node:os";
import type { OwnerConfigManager } from "../config/owner.js";
import { ProcessMetricsSampler } from "../metrics/process.js";

export async function createServer(agent: AgentEngine, options: { auth: AdminAuth; host: string; port: number; groups?: GroupRepository; dashboardDir?: string; gateway?: ZaloGateway; durable?: DurableMessageRepository; startupError?: string; allowExternalAi?: boolean; ownerConfig?: OwnerConfigManager; trustedOrigin?: string }): Promise<FastifyInstance> {
  const app = Fastify({ logger: true, bodyLimit: 32 * 1024, trustProxy: false });
  const startedAt = Date.now();
  const processMetrics = new ProcessMetricsSampler();
  const requestMetrics = { count: 0, totalLatencyMs: 0, maxLatencyMs: 0 };
  const requestStartedAt = new WeakMap<object, number>();
  app.log.info({ dashboardDir: options.dashboardDir ?? "dashboard" }, "dashboard root");
  await app.register(cookie);
  await app.register(helmet, { contentSecurityPolicy: { directives: { defaultSrc: ["'self'"], objectSrc: ["'none'"], baseUri: ["'self'"] } } });
  await app.register(rateLimit, { max: 120, timeWindow: "1 minute" });
  app.addHook("onRequest", async (request) => { requestStartedAt.set(request, Date.now()); });
  app.addHook("onResponse", async (request) => {
    const started = requestStartedAt.get(request);
    if (started === undefined) return;
    const latencyMs = Date.now() - started;
    requestMetrics.count += 1;
    requestMetrics.totalLatencyMs += latencyMs;
    requestMetrics.maxLatencyMs = Math.max(requestMetrics.maxLatencyMs, latencyMs);
  });
  app.post("/api/auth/login", async (request, reply) => {
    const session = await options.auth.login(request.ip, request.body);
    if (!session) return reply.code(401).send({ error: "invalid_credentials_or_rate_limited" });
    reply.setCookie("aeris_session", session.token, options.auth.cookieOptions());
    return { ok: true, expiresAt: session.expiresAt };
  });
  app.post("/api/auth/logout", async (request, reply) => {
    const token = request.cookies.aeris_session;
    if (!options.auth.isValid(token) || !options.auth.verifyCsrf(token!, typeof request.headers["x-aeris-csrf"] === "string" ? request.headers["x-aeris-csrf"] as string : undefined)) return reply.code(403).send({ error: "csrf_rejected" });
    options.auth.logout(token);
    reply.clearCookie("aeris_session", { path: "/" });
    return { ok: true };
  });
  app.get("/api/auth/session", async (request, reply) => {
    if (!options.auth.isValid(request.cookies.aeris_session)) return reply.code(401).send({ error: "unauthorized" });
    return { authenticated: true, csrfToken: options.auth.csrfToken(request.cookies.aeris_session!) };
  });
  app.addHook("onRequest", async (request, reply) => {
    if (request.url === "/api/health" || request.url === "/api/auth/login" || request.url === "/api/auth/session"
      || request.url === "/" || request.url.startsWith("/app.js") || request.url.startsWith("/style.css") || ["/manifest.webmanifest", "/sw.js", "/icon.svg"].includes(request.url)
      || request.url.startsWith("/assets/") || request.url === "/sw.js" || request.url === "/manifest.webmanifest" || request.url === "/icon.svg") return;
    if (!options.auth.isValid(request.cookies.aeris_session)) return reply.code(401).send({ error: "unauthorized" });
    if (request.method !== "GET") {
      const csrfHeader = request.headers["x-aeris-csrf"];
      if (!options.auth.verifyCsrf(request.cookies.aeris_session!, typeof csrfHeader === "string" ? csrfHeader : undefined)) return reply.code(403).send({ error: "csrf_rejected" });
      const origin = request.headers.origin;
      if (!origin) return reply.code(403).send({ error: "origin_required" });
      let url: URL;
      try { url = new URL(origin); } catch { return reply.code(403).send({ error: "origin_rejected" }); }
      const host = request.headers.host;
      const localOrigin = (url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "::1") && (url.protocol === "http:" || url.protocol === "https:");
      if (!localOrigin && (!options.trustedOrigin || origin !== options.trustedOrigin)) return reply.code(403).send({ error: "origin_rejected" });
    }
  });

  app.get("/api/health", async (_request, reply) => {
    const gateway = options.gateway?.getConnectionState?.() ?? "DISCONNECTED";
    const healthy = !options.startupError;
    if (!healthy) reply.code(503);
    return { ok: healthy, uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000), database: options.durable ? "open" : "not_configured", gateway, ...(options.startupError ? { error: options.startupError } : {}) };
  });
  app.get("/api/meta", async () => ({ version: process.env.npm_package_version ?? "0.2.0" }));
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
    try { return reply.type("text/html; charset=utf-8").send(await readFile(resolve(options.dashboardDir ?? "dashboard", "index.html"), "utf8")); }
    catch { return reply.code(503).type("text/plain").send("Aeris dashboard is not built yet"); }
  });
  app.get<{ Params: { asset: string } }>("/assets/:asset", async (request, reply) => {
    const asset = request.params.asset;
    if (!/^[a-zA-Z0-9._-]+\.(?:js|css)$/.test(asset)) return reply.code(404).send({ error: "not_found" });
    const contentType = asset.endsWith("webmanifest") ? "application/manifest+json" : asset.endsWith("svg") ? "image/svg+xml" : asset.endsWith("css") ? "text/css" : "text/javascript";
    try { return reply.type(`${contentType}; charset=utf-8`).send(await readFile(resolve(options.dashboardDir ?? "dashboard", "assets", asset), "utf8")); }
    catch { return reply.code(404).send({ error: "not_found" }); }
  });
  app.get("/api/status", async () => {
    const metrics = processMetrics.sample();
    return { agent: agent.getStatus(), gateway: { kind: options.gateway?.kind ?? "unknown", state: options.gateway?.getConnectionState?.() ?? (agent.getStatus().connected ? "CONNECTED" : "DISCONNECTED"), error: options.startupError ?? options.gateway?.getConnectionError?.() ?? null }, aiEnabled: options.allowExternalAi ?? false, metrics: { ...metrics, systemMemoryBytes: os.totalmem(), startupMs: Date.now() - startedAt, requestCount: requestMetrics.count, requestAvgLatencyMs: requestMetrics.count ? Number((requestMetrics.totalLatencyMs / requestMetrics.count).toFixed(2)) : 0, requestMaxLatencyMs: requestMetrics.maxLatencyMs, queue: agent.getMetrics() }, ...options.durable?.stats() };
  });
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
  app.post("/api/groups/sync", async (_request, reply) => {
    if (!options.gateway || options.gateway.kind !== "zca-js") return reply.code(409).send({ error: "zalo_gateway_not_selected" });
    try {
      const discovered = await options.gateway.getGroups();
      for (const item of discovered) {
        const existing = options.groups?.get(item.id);
        const next = existing ? { ...existing, name: item.name, enabled: false, mode: "OFF" as const } : { id: item.id, name: item.name, enabled: false, mode: "OFF" as const, externalAiAllowed: false };
        const saved = options.groups?.upsert(next);
        if (saved) agent.setGroup(saved);
      }
      return { count: discovered.length, groups: options.groups?.list() ?? [] };
    } catch (error) { return reply.code(503).send({ error: "group_sync_failed", message: error instanceof Error ? error.message.slice(0, 200) : "unknown" }); }
  });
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
  app.get("/api/approvals", async () => ({ approvals: options.durable?.listApprovals() ?? [] }));
  app.get("/api/logs", async (request) => {
    const parsed = z.object({ limit: z.coerce.number().int().min(1).max(200).default(50) }).safeParse(request.query);
    return { logs: options.durable?.logs(parsed.success ? parsed.data.limit : 50) ?? [] };
  });
  app.get("/api/logs/export", async (_request, reply) => {
    const logs = options.durable?.logs(200) ?? [];
    return reply.type("text/csv; charset=utf-8").header("content-disposition", "attachment; filename= aeri-logs.csv").send(["kind,groupId,messageId,createdAt", ...logs.map((item) => [item.kind, item.groupId ?? "", item.messageId ?? "", item.createdAt].map((value) => `"${String(value).replaceAll('"', '""')}"`).join(","))].join("\n"));
  });
  app.get("/api/ai/usage", async () => ({ providerConfigured: options.allowExternalAi ?? false, ...options.durable?.stats() }));
  app.get("/api/ai/settings", async () => ({ enabled: options.allowExternalAi ?? false, configuredProvider: options.allowExternalAi ? "configured" : "off", externallyProcessedGroups: options.groups?.list().filter((group) => group.enabled && group.externalAiAllowed).map((group) => group.id) ?? [], note: "Provider secrets are server-side only; enable per group and review provider retention before use." }));
  app.get("/api/owner/config", async (_request, reply) => {
    if (!options.ownerConfig) return reply.code(404).send({ error: "owner_config_unavailable" });
    return options.ownerConfig.public();
  });
  app.patch("/api/owner/config", async (request, reply) => {
    if (!options.ownerConfig) return reply.code(404).send({ error: "owner_config_unavailable" });
    try { return await options.ownerConfig.update(request.body); }
    catch { return reply.code(400).send({ error: "invalid_owner_config" }); }
  });
  app.post<{ Params: { id: string } }>("/api/approvals/:id/reject", async (request, reply) => {
    const parsed = z.object({ id: z.string().min(1).max(512) }).safeParse(request.params);
    if (!parsed.success || !options.durable) return reply.code(400).send({ error: "invalid_request" });
    return options.durable.resolveApproval(parsed.data.id, false) ? { ok: true } : reply.code(404).send({ error: "approval_missing_or_expired" });
  });
  app.post<{ Params: { id: string }; Body: { draftText?: string } }>("/api/approvals/:id/approve", async (request, reply) => {
    const parsed = z.object({ id: z.string().min(1).max(512) }).safeParse(request.params);
    const body = z.object({ draftText: z.string().max(1000).optional() }).strict().safeParse(request.body ?? {});
    if (!parsed.success || !body.success || !options.durable) return reply.code(400).send({ error: "invalid_request" });
    const approval = options.durable.listApprovals().find((item) => item.id === parsed.data.id);
    if (!approval || !options.gateway || options.gateway.getConnectionState?.() !== "CONNECTED") return reply.code(409).send({ error: "approval_unavailable_or_gateway_disconnected" });
    if (!agent.getStatus().enabled || agent.getStatus().killed || !agent.getGroup(approval.groupId)?.enabled) return reply.code(409).send({ error: "dispatch_authorization_changed" });
    if (options.durable.isActive(approval.groupId)) return reply.code(409).send({ error: "human_takeover_active" });
    if (!options.durable.resolveApproval(approval.id, true)) return reply.code(409).send({ error: "approval_expired" });
    const draft = body.data.draftText ?? approval.draftText;
    if (!draft.trim() || draft.length > 1000) return reply.code(400).send({ error: "invalid_draft" });
    const key = `approval:${approval.id}`;
    if (!options.durable.create({ key, groupId: approval.groupId, sourceMessageId: approval.sourceMessageId })) return reply.code(409).send({ error: "already_dispatched" });
    try {
      const result = await options.gateway.send({ groupId: approval.groupId, text: `${draft.trim()}\n\n— Aeris (automated)`, idempotencyKey: key });
      options.durable.setOutboundStatus(key, result === "sent" ? "SENT" : "UNKNOWN");
      return { ok: result === "sent", outcome: result };
    } catch {
      options.durable.setOutboundStatus(key, "UNKNOWN");
      return reply.code(503).send({ error: "send_outcome_unknown" });
    }
  });
  app.get("/api/connection/status", async () => ({ state: options.gateway?.getConnectionState?.() ?? "DISCONNECTED", error: options.startupError ?? options.gateway?.getConnectionError?.() ?? null, gateway: options.gateway?.kind ?? "unknown" }));
  app.get("/api/connection/qr", async (_request, reply) => {
    const qr = options.gateway?.getQr?.();
    if (!qr || !qr.imageDataUrl) return reply.code(404).send({ error: "qr_unavailable_or_expired" });
    return { imageDataUrl: qr.imageDataUrl, expiresAt: qr.expiresAt };
  });
  app.post("/api/connection/login", async (request, reply) => {
    if (options.gateway?.kind !== "zca-js" || !options.gateway.loginQr) return reply.code(409).send({ error: "zalo_gateway_not_selected" });
    const parsed = z.object({ confirmUnofficialRisk: z.literal(true) }).safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "explicit_unofficial_risk_acknowledgement_required" });
    if (options.gateway.getConnectionState?.() === "CONNECTED") return reply.code(409).send({ error: "already_connected" });
    try { const pending = options.gateway.loginQr(() => undefined); void pending.catch(() => undefined); return { ok: true, state: options.gateway.getConnectionState?.() }; }
    catch (error) { return reply.code(503).send({ error: "qr_login_failed", message: error instanceof Error ? error.message.slice(0, 200) : "unknown" }); }
  });
  app.post("/api/connection/qr/regenerate", async (request, reply) => {
    if (options.gateway?.kind !== "zca-js" || !options.gateway.loginQr) return reply.code(409).send({ error: "zalo_gateway_not_selected" });
    const parsed = z.object({ confirmUnofficialRisk: z.literal(true) }).safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "explicit_unofficial_risk_acknowledgement_required" });
    const pending = options.gateway.loginQr(() => undefined);
    void pending.catch(() => undefined);
    return { ok: true };
  });
  app.post("/api/connection/reconnect", async (_request, reply) => {
    if (!options.gateway) return reply.code(409).send({ error: "gateway_missing" });
    try { await options.gateway.stop(); await options.gateway.start(); return { ok: true, state: options.gateway.getConnectionState?.() ?? "RECONNECTING" }; }
    catch (error) { agent.setConnected(false); return reply.code(503).send({ error: "reconnect_failed", message: error instanceof Error ? error.message.slice(0, 200) : "unknown" }); }
  });
  app.post("/api/connection/logout", async (_request, reply) => {
    try { await options.gateway?.logout?.(); agent.setConnected(false); agent.kill(); return { ok: true }; }
    catch { return reply.code(503).send({ error: "logout_failed" }); }
  });
  app.post<{ Params: { id: string }; Body: { duration: "15m" | "1h" | "manual" | "resume" } }>("/api/groups/:id/takeover", async (request, reply) => {
    const parsed = z.object({ id: z.string().min(1).max(256) }).safeParse(request.params);
    const body = z.object({ duration: z.enum(["15m", "1h", "manual", "resume"]) }).safeParse(request.body);
    if (!parsed.success || !body.success || !agent.getGroup(parsed.data.id)) return reply.code(404).send({ error: "group_not_found" });
    const duration = body.data.duration === "resume" ? 0 : body.data.duration === "manual" ? null : body.data.duration === "15m" ? 15 * 60_000 : 60 * 60_000;
    agent.takeover(parsed.data.id, duration, "dashboard");
    return { ok: true };
  });
  app.delete<{ Params: { id: string } }>("/api/groups/:id/context", async (request, reply) => {
    const parsed = z.object({ id: z.string().min(1).max(256) }).safeParse(request.params);
    if (!parsed.success || !options.durable) return reply.code(400).send({ error: "invalid_request" });
    return { deleted: options.durable.clearContext(parsed.data.id) };
  });
  app.setErrorHandler((error, _request, reply) => {
    app.log.error({ err: error }, "request failed");
    return reply.code(500).send({ error: "internal_error" });
  });
  await app.listen({ host: options.host, port: options.port });
  return app;
}
