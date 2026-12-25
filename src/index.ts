import { resolve } from "node:path";
import { loadConfig } from "./config/env.js";
import { GroupRepository, openDatabase } from "./database/store.js";
import { AgentEngine } from "./engine/agent.js";
import { MockGateway } from "./gateway/mock.js";
import { createServer } from "./api/server.js";
import { AdminAuth, hashPassword } from "./api/auth.js";

const config = loadConfig();
openDatabase(resolve(config.DATA_DIR, "aeris.sqlite"));
const gateway = new MockGateway();
const agent = new AgentEngine(gateway, {
  // Conservative starter classifier: no unsolicited replies. AI is not wired in.
  decide: async (message) => message.mentionOwner || Boolean(message.replyToId)
    ? { action: "ESCALATE", reason: "Manual review required; AI decision engine not configured" }
    : { action: "IGNORE", reason: "Silence is the default" },
  onEvent: (event) => console.info(JSON.stringify({ ...event, timestamp: Date.now() })),
});
await agent.start();

if (config.NODE_ENV !== "test") {
  const password = config.AERIS_ADMIN_PASSWORD ?? "development-only-password-change-me";
  const auth = new AdminAuth({ passwordHash: await hashPassword(password), secureCookie: config.NODE_ENV === "production" });
  const server = await createServer(agent, { auth, host: config.HOST, port: config.PORT, groups: new GroupRepository(openDatabase(resolve(config.DATA_DIR, "aeris.sqlite"))), dashboardDir: resolve("dist/dashboard") });
  const shutdown = async () => {
    await server.close();
    await agent.stop();
    process.exitCode = 0;
  };
  process.once("SIGINT", () => { void shutdown(); });
  process.once("SIGTERM", () => { void shutdown(); });
}
