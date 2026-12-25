import { describe, expect, it, vi } from "vitest";
import { AgentEngine } from "../src/engine/agent.js";
import { MockGateway } from "../src/gateway/mock.js";
import type { GroupConfig, IncomingMessage } from "../src/shared/types.js";

const message = (overrides: Partial<IncomingMessage> = {}): IncomingMessage => ({
  id: "msg-1", groupId: "g-1", senderId: "u-2", senderIsSelf: false,
  isGroup: true, text: "Xin chào", timestamp: Date.now(), mentionOwner: true,
  ...overrides,
});
const group = (overrides: Partial<GroupConfig> = {}): GroupConfig => ({
  id: "g-1", name: "Synthetic group", mode: "SMART", enabled: true,
  externalAiAllowed: false, revision: 0, ...overrides,
});

function setup(decide = vi.fn(async () => ({ action: "REPLY" as const, reason: "test", text: "Mình sẽ kiểm tra." }))) {
  const gateway = new MockGateway();
  const agent = new AgentEngine(gateway, { decide });
  return { gateway, agent, decide };
}

describe("Aeris fail-closed event engine", () => {
  it("cannot send while global agent is disabled", async () => {
    const { gateway, agent, decide } = setup();
    await agent.start(); agent.setGroup(group());
    await agent.handle(message());
    expect(decide).not.toHaveBeenCalled(); expect(gateway.sent).toHaveLength(0);
  });

  it("blocks disabled and unlisted groups before decision processing", async () => {
    const { gateway, agent, decide } = setup();
    await agent.start(); agent.setGlobal(true);
    await agent.setGroup(group({ enabled: false }));
    await agent.handle(message());
    await agent.handle(message({ id: "msg-2", groupId: "unknown" }));
    expect(decide).not.toHaveBeenCalled(); expect(gateway.sent).toHaveLength(0);
  });

  it("ignores direct messages and self-generated messages", async () => {
    const { gateway, agent, decide } = setup();
    await agent.start(); agent.setGlobal(true); agent.setGroup(group());
    await agent.handle(message({ isGroup: false }));
    await agent.handle(message({ id: "msg-2", senderIsSelf: true }));
    expect(decide).not.toHaveBeenCalled(); expect(gateway.sent).toHaveLength(0);
  });

  it("deduplicates incoming messages", async () => {
    const { gateway, agent, decide } = setup();
    await agent.start(); agent.setGlobal(true); agent.setGroup(group());
    await agent.handle(message()); await agent.handle(message());
    expect(decide).toHaveBeenCalledTimes(1); expect(gateway.sent).toHaveLength(1);
  });

  it("kill switch cancels an in-flight decision", async () => {
    let finish!: (decision: { action: "REPLY"; reason: string; text: string }) => void;
    const decide = vi.fn(() => new Promise<{ action: "REPLY"; reason: string; text: string }>((resolve) => { finish = resolve; }));
    const { gateway, agent } = setup(decide);
    await agent.start(); agent.setGlobal(true); agent.setGroup(group());
    const task = agent.handle(message());
    agent.kill(); finish({ action: "REPLY", reason: "late", text: "Too late" }); await task;
    expect(gateway.sent).toHaveLength(0);
  });

  it("configuration revision invalidates in-flight response", async () => {
    let finish!: (decision: { action: "REPLY"; reason: string; text: string }) => void;
    const decide = vi.fn(() => new Promise<{ action: "REPLY"; reason: string; text: string }>((resolve) => { finish = resolve; }));
    const { gateway, agent } = setup(decide);
    await agent.start(); agent.setGlobal(true); agent.setGroup(group());
    const task = agent.handle(message());
    agent.setGroup(group({ mode: "OFF", enabled: false }));
    finish({ action: "REPLY", reason: "late", text: "Too late" }); await task;
    expect(gateway.sent).toHaveLength(0);
  });

  it("never retries a send with an unknown outcome", async () => {
    const { gateway, agent } = setup();
    vi.spyOn(gateway, "send").mockResolvedValue("unknown");
    await agent.start(); agent.setGlobal(true); agent.setGroup(group());
    await agent.handle(message());
    expect(gateway.send).toHaveBeenCalledTimes(1);
  });

  it("monitor mode observes without invoking decision engine", async () => {
    const { gateway, agent, decide } = setup();
    await agent.start(); agent.setGlobal(true); agent.setGroup(group({ mode: "MONITOR" }));
    await agent.handle(message());
    expect(decide).not.toHaveBeenCalled(); expect(gateway.sent).toHaveLength(0);
  });

  it("serializes active work within one group by cancelling the older decision", async () => {
    const resolutions: Array<(value: { action: "REPLY"; reason: string; text: string }) => void> = [];
    const decide = vi.fn(() => new Promise<{ action: "REPLY"; reason: string; text: string }>((resolve) => resolutions.push(resolve)));
    const { gateway, agent } = setup(decide);
    await agent.start(); agent.setGlobal(true); agent.setGroup(group());
    const older = agent.handle(message({ id: "older" }));
    const newer = agent.handle(message({ id: "newer" }));
    resolutions[0]?.({ action: "REPLY", reason: "old", text: "old reply" });
    resolutions[1]?.({ action: "REPLY", reason: "new", text: "new reply" });
    await Promise.all([older, newer]);
    expect(gateway.sent).toHaveLength(1);
    expect(gateway.sent[0]?.text).toContain("new reply");
  });

  it("does not invoke external decision engine in RULE mode", async () => {
    const { gateway, agent, decide } = setup();
    await agent.start(); agent.setGlobal(true); agent.setGroup(group({ mode: "RULE" }));
    await agent.handle(message());
    expect(decide).not.toHaveBeenCalled(); expect(gateway.sent).toHaveLength(0);
  });

  it("durably claims message IDs before deciding", async () => {
    let claimed = false;
    const decide = vi.fn(async () => ({ action: "REPLY" as const, reason: "test", text: "ok" }));
    const gateway = new MockGateway();
    const agent = new AgentEngine(gateway, { decide, processed: { claimMessage: () => { if (claimed) return false; claimed = true; return true; } } });
    await agent.start(); agent.setGlobal(true); agent.setGroup(group());
    await agent.handle(message());
    expect(decide).toHaveBeenCalledTimes(1);
  });

  it("human takeover prevents a reply and cancels in-flight work", async () => {
    let active = false;
    let finish!: (value: { action: "REPLY"; reason: string; text: string }) => void;
    const decide = vi.fn(() => new Promise<{ action: "REPLY"; reason: string; text: string }>((resolve) => { finish = resolve; }));
    const { gateway, agent } = setup(decide);
    const engine = new AgentEngine(gateway, { decide, takeover: { isActive: () => active, take: () => { active = true; }, resume: () => { active = false; } } });
    await engine.start(); engine.setGlobal(true); engine.setGroup(group());
    const task = engine.handle(message());
    engine.takeover("g-1", 60_000);
    finish({ action: "REPLY", reason: "late", text: "too late" });
    await task;
    expect(gateway.sent).toHaveLength(0);
  });
});
