import { describe, expect, it } from "vitest";
import { AgentEngine } from "../src/engine/agent.js";
import { MockGateway } from "../src/gateway/mock.js";
import { ProcessMetricsSampler } from "../src/metrics/process.js";

const message = (id: string) => ({
  id,
  groupId: "soak-group",
  senderId: "sender",
  text: "hello",
  timestamp: Date.now(),
  isGroup: true,
  senderIsSelf: false,
  mentionOwner: true,
});

describe("lightweight process soak metrics", () => {
  it("measures RSS, heap, CPU and queue behavior over a real message loop", async () => {
    const gateway = new MockGateway();
    const events: Array<{ kind: string }> = [];
    const agent = new AgentEngine(gateway, {
      maxPending: 8,
      decide: async () => {
        await new Promise((resolve) => setTimeout(resolve, 2));
        return { action: "IGNORE", reason: "soak" };
      },
      onEvent: (event) => events.push(event),
    });
    agent.setGroup({ id: "soak-group", name: "soak", enabled: true, mode: "SMART", externalAiAllowed: false, revision: 0 });
    await agent.start();
    agent.setGlobal(true);
    const sampler = new ProcessMetricsSampler();
    const before = sampler.sample();
    const started = performance.now();
    for (let index = 0; index < 40; index += 1) gateway.emit(message(`soak-${index}`));
    await new Promise((resolve) => setTimeout(resolve, 30));
    const elapsedMs = performance.now() - started;
    const after = sampler.sample();
    const metrics = { rssBytes: after.rssBytes, heapUsedBytes: after.heapUsedBytes, cpuPercent: after.cpuPercent, elapsedMs: Number(elapsedMs.toFixed(2)), pending: agent.getMetrics().pending, events: events.length };
    console.info(JSON.stringify({ soak: "message-loop", before, after, measured: metrics }));
    expect(after.rssBytes).toBeGreaterThan(0);
    expect(after.heapUsedBytes).toBeGreaterThan(0);
    expect(after.cpuPercent).not.toBeNull();
    expect(agent.getMetrics().pending).toBeLessThanOrEqual(8);
    await agent.stop();
  });

  it("measures startup and reconnect loop latency with the in-process gateway", async () => {
    const gateway = new MockGateway();
    const agent = new AgentEngine(gateway, { decide: async () => ({ action: "IGNORE", reason: "reconnect" }) });
    const sampler = new ProcessMetricsSampler();
    const started = performance.now();
    await agent.start();
    const startupMs = performance.now() - started;
    const reconnectLatencies: number[] = [];
    for (let index = 0; index < 10; index += 1) {
      const loopStarted = performance.now();
      await gateway.stop();
      await gateway.start();
      reconnectLatencies.push(performance.now() - loopStarted);
    }
    const sample = sampler.sample();
    const maxReconnectMs = Math.max(...reconnectLatencies);
    console.info(JSON.stringify({ soak: "reconnect-loop", measured: { startupMs: Number(startupMs.toFixed(2)), reconnectCount: reconnectLatencies.length, maxReconnectMs: Number(maxReconnectMs.toFixed(2)), rssBytes: sample.rssBytes, heapUsedBytes: sample.heapUsedBytes } }));
    expect(startupMs).toBeGreaterThanOrEqual(0);
    expect(reconnectLatencies).toHaveLength(10);
    expect(maxReconnectMs).toBeGreaterThanOrEqual(0);
    await agent.stop();
  });
});

