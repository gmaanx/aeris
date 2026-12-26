import { resolve } from "node:path";
import { loadConfig, loadEnvironmentFile } from "./config/env.js";
import { DurableMessageRepository, GroupRepository, openDatabase } from "./database/store.js";
import { AgentEngine } from "./engine/agent.js";
import { MockGateway } from "./gateway/mock.js";
import { ZaloJsGateway } from "./gateway/zalo.js";
import { createServer } from "./api/server.js";
import { AdminAuth, hashPassword, passwordWarning } from "./api/auth.js";
import { ConversationIntelligence } from "./ai/decision.js";
import { GeminiProvider, GroqProvider } from "./ai/providers.js";
import { defaultOwnerConfig, OwnerConfigManager } from "./config/owner.js";

await loadEnvironmentFile();
const config = loadConfig();
const ownerConfig = await OwnerConfigManager.load(defaultOwnerConfig({ aiEnabled: config.aiEnabled, allowExternalAi: config.AERIS_AI_ALLOW_EXTERNAL === "true", geminiModel: config.GEMINI_MODEL, groqModel: config.GROQ_MODEL, geminiConfigured: Boolean(config.GEMINI_API_KEY), groqConfigured: Boolean(config.GROQ_API_KEY) }), resolve(config.DATA_DIR, "owner-config.json"), { geminiConfigured: Boolean(config.GEMINI_API_KEY), groqConfigured: Boolean(config.GROQ_API_KEY) });
const db = openDatabase(resolve(config.DATA_DIR, "aeris.sqlite"));
const groups = new GroupRepository(db);
const durable = new DurableMessageRepository(db);
const gateway = config.AERIS_GATEWAY === "zalo"
  ? new ZaloJsGateway({ sessionFile: resolve(config.AERIS_SESSION_FILE), encryptionKey: config.AERIS_SESSION_KEY ?? "" })
  : new MockGateway();
const providers = [];
if (config.aiEnabled && config.AERIS_AI_ALLOW_EXTERNAL === "true") {
  if (config.GROQ_API_KEY) providers.push(new GroqProvider(config.GROQ_API_KEY, config.GROQ_MODEL));
  if (config.GEMINI_API_KEY && config.GEMINI_MODEL) providers.push(new GeminiProvider(config.GEMINI_API_KEY, config.GEMINI_MODEL));
}
const runtimeConfig = ownerConfig.get();
const intelligence = new ConversationIntelligence(providers, { dailyRequests: runtimeConfig.budgets.dailyRequests, monthlyRequests: runtimeConfig.budgets.monthlyRequests, dailyCostUsd: runtimeConfig.budgets.dailyCostUsd, monthlyCostUsd: runtimeConfig.budgets.monthlyCostUsd, maxInputChars: runtimeConfig.context.maxChars, maxOutputTokens: 600, timeoutMs: 12_000, systemInstructions: runtimeConfig.instructions }, config.aiEnabled && config.AERIS_AI_ALLOW_EXTERNAL === "true" && !runtimeConfig.safeMode && runtimeConfig.provider !== "off");
ownerConfig.onChange((next) => intelligence.updateSettings({ enabled: config.aiEnabled && config.AERIS_AI_ALLOW_EXTERNAL === "true" && !next.safeMode && next.provider !== "off", budget: { dailyRequests: next.budgets.dailyRequests, monthlyRequests: next.budgets.monthlyRequests, dailyCostUsd: next.budgets.dailyCostUsd, monthlyCostUsd: next.budgets.monthlyCostUsd, maxInputChars: next.context.maxChars, systemInstructions: next.instructions }, contextMessages: next.context.maxMessages }));
if (config.AERIS_GATEWAY === "zalo") await (gateway as ZaloJsGateway).restoreSession();
const agent = new AgentEngine(gateway, {
  decide: async (message, group) => intelligence.decide(message, group, durable.recentContext(group.id).map((entry) => `${entry.senderId}: ${entry.content}`)),
  context: durable,
  approvals: { create: (input) => durable.createApproval(input) },
  processed: durable,
  outbound: durable,
  takeover: durable,
  audit: durable,
  onMessage: (message) => { if (groups.get(message.groupId)?.enabled) durable.addContext(message.groupId, message.id, message.senderId, message.text); },
  onEvent: (event) => console.info(JSON.stringify({ ...event, timestamp: Date.now() })),
});
for (const group of groups.list()) agent.setGroup(group);
gateway.onConnectionState?.((state) => agent.setConnected(state === "CONNECTED"));
let gatewayStartError: string | undefined;
try { await agent.start(); } catch (error) { gatewayStartError = error instanceof Error ? error.message : "gateway_start_failed"; }
const cleanupTimer = setInterval(() => durable.cleanup(24 * 60 * 60_000), 60 * 60_000);
cleanupTimer.unref();

if (config.NODE_ENV !== "test") {
  if (!config.AERIS_ADMIN_PASSWORD) throw new Error("Set AERIS_ADMIN_PASSWORD in .env before starting Aeris");
  const password = config.AERIS_ADMIN_PASSWORD;
  const warning = passwordWarning(password);
  if (warning) console.warn(`Warning: ${warning}`);
  const auth = new AdminAuth({ passwordHash: await hashPassword(password), secureCookie: config.NODE_ENV === "production" });
  const server = await createServer(agent, { auth, host: config.HOST, port: config.PORT, groups, dashboardDir: resolve("dist/dashboard"), gateway, durable, ...(gatewayStartError ? { startupError: gatewayStartError } : {}), allowExternalAi: config.AERIS_AI_ALLOW_EXTERNAL === "true", ownerConfig, ...(config.AERIS_PUBLIC_ORIGIN ? { trustedOrigin: config.AERIS_PUBLIC_ORIGIN } : {}) });
  const shutdown = async () => {
    await server.close();
    clearInterval(cleanupTimer);
    await agent.stop();
    db.close();
    process.exitCode = 0;
  };
  process.once("SIGINT", () => { void shutdown(); });
  process.once("SIGTERM", () => { void shutdown(); });
}
