import type { Decision, GroupConfig, IncomingMessage } from "../shared/types.js";
import type { ZaloGateway } from "../gateway/interface.js";
import { hasOwnerMention } from "../ai/decision.js";

export interface AgentState {
  enabled: boolean;
  killed: boolean;
  connected: boolean;
  revision: number;
}

export type DecisionEngine = (message: IncomingMessage, group: GroupConfig) => Promise<Decision>;
export type RuleEngine = (message: IncomingMessage, group: GroupConfig) => Decision | undefined;

export interface AgentOptions {
  decide: DecisionEngine;
  onMessage?: (message: IncomingMessage, group: GroupConfig) => void;
  approvals?: { create(input: { id: string; groupId: string; sourceMessageId: string; draftText: string; context: string[]; expiresAt: number }): void };
  context?: { recentContext(groupId: string, limit?: number): Array<{ senderId: string; content: string }>; addContext(groupId: string, messageId: string, senderId: string, content: string): void };
  processed?: { claimMessage(id: string, groupId: string): boolean };
  outbound?: { create(input: { key: string; groupId: string; sourceMessageId: string }): boolean; setOutboundStatus(key: string, status: "SENT" | "UNKNOWN" | "FAILED"): void };
  takeover?: { isActive(groupId: string): boolean; take(groupId: string, untilAt: number, reason: string): void; resume(groupId: string): void };
  audit?: { record(event: { kind: string; groupId?: string; messageId?: string }): void };
  rule?: RuleEngine;
  maxSeenIds?: number;
  maxPending?: number;
  onEvent?: (event: { kind: string; groupId?: string; messageId?: string }) => void;
}

/** Fail-closed event engine. Decisions never receive a gateway or credentials. */
export class AgentEngine {
  private readonly groups = new Map<string, GroupConfig>();
  private readonly seen = new Map<string, number>();
  private readonly pending = new Map<string, AbortController>();
  private readonly lastReplyAt = new Map<string, number>();
  private readonly groupReplyTimes = new Map<string, number[]>();
  private readonly globalReplyTimes: number[] = [];
  private readonly recentMessages = new Map<string, Array<{ message: IncomingMessage; receivedAt: number }>>();
  private readonly maxSeenIds: number;
  private readonly maxPending: number;
  private unsubscribe: (() => void) | undefined;
  private state: AgentState = { enabled: false, killed: true, connected: false, revision: 0 };

  constructor(private readonly gateway: ZaloGateway, private readonly options: AgentOptions) {
    this.maxSeenIds = options.maxSeenIds ?? 10_000;
    this.maxPending = options.maxPending ?? 100;
  }

  getStatus(): Readonly<AgentState> { return { ...this.state }; }
  getMetrics(): { pending: number; seen: number; maxPending: number; maxSeenIds: number } {
    return { pending: this.pending.size, seen: this.seen.size, maxPending: this.maxPending, maxSeenIds: this.maxSeenIds };
  }
  listGroups(): GroupConfig[] { return [...this.groups.values()].map((group) => ({ ...group })); }
  getGroup(id: string): GroupConfig | undefined { const group = this.groups.get(id); return group && { ...group }; }

  setGlobal(enabled: boolean): void {
    this.state = { ...this.state, enabled, killed: !enabled, revision: this.state.revision + 1 };
    if (!enabled) this.cancelPending();
    this.options.onEvent?.({ kind: enabled ? "agent.enabled" : "agent.disabled" });
  }

  kill(): void {
    this.state = { ...this.state, enabled: false, killed: true, revision: this.state.revision + 1 };
    this.cancelPending();
    this.options.onEvent?.({ kind: "agent.killed" });
  }

  setConnected(connected: boolean): void {
    this.state = { ...this.state, connected };
    if (!connected) this.cancelPending();
  }

  setGroup(group: GroupConfig): void {
    const previous = this.groups.get(group.id);
    const next = { ...group, revision: (previous?.revision ?? group.revision) + 1 };
    this.groups.set(group.id, next);
    this.cancelPending(group.id);
  }

  takeover(groupId: string, durationMs: number | null, reason = "owner_takeover"): void {
    this.cancelPending(groupId);
    if (durationMs === null) this.options.takeover?.take(groupId, Number.MAX_SAFE_INTEGER, reason);
    else if (durationMs <= 0) this.options.takeover?.resume(groupId);
    else this.options.takeover?.take(groupId, Date.now() + Math.min(durationMs, 24 * 60 * 60_000), reason);
    this.options.onEvent?.({ kind: durationMs === null ? "takeover.manual" : durationMs <= 0 ? "takeover.resumed" : "takeover.paused", groupId });
  }

  async start(): Promise<void> {
    if (this.unsubscribe) return;
    if (!this.unsubscribe) this.unsubscribe = this.gateway.onMessage((message) => { void this.handle(message); });
    try {
      await this.gateway.start();
      const verified = this.gateway.getConnectionState?.();
      this.state = { ...this.state, connected: verified ? verified === "CONNECTED" : true };
    } catch (error) {
      this.state = { ...this.state, connected: false };
      throw error;
    }
  }

  async stop(): Promise<void> {
    this.kill();
    this.unsubscribe?.();
    this.unsubscribe = undefined;
    this.state = { ...this.state, connected: false };
    await this.gateway.stop();
  }

  async handle(message: IncomingMessage): Promise<void> {
    if (!this.isValidMessage(message)) return this.log("event.invalid", message);
    if (!this.state.enabled || this.state.killed || !this.state.connected) return this.log("event.blocked.global", message);
    const group = this.groups.get(message.groupId);
    if (!group || !group.enabled || group.mode === "OFF") return this.log("event.blocked.group", message);
    if (!message.isGroup || message.senderIsSelf) return this.log("event.ignored", message);
    if (this.seen.has(message.id)) return this.log("event.duplicate", message);
    if (this.options.processed && !this.options.processed.claimMessage(message.id, message.groupId)) return this.log("event.duplicate", message);
    this.remember(message.id);

    if (group.mode === "MONITOR") return this.log("event.monitored", message);
    if ((group.mode === "MENTION" || group.mode === "SMART") && !hasOwnerMention(message)) return this.log("event.ignored", message);
    if (this.pending.size >= this.maxPending && !this.pending.has(message.groupId)) return this.log("event.queue.full", message);
    const now = Date.now();
    const buffered = (this.recentMessages.get(message.groupId) ?? []).filter((item) => now - item.receivedAt < 2_000);
    buffered.push({ message, receivedAt: now });
    while (buffered.length > 4) buffered.shift();
    this.recentMessages.set(message.groupId, buffered);
    while (this.recentMessages.size > 1_000) this.recentMessages.delete(this.recentMessages.keys().next().value!);
    // Coalesce quick successive fragments from the same sender so "@Aeris ..." + follow-up
    // is understood as one request, while retaining the latest id for idempotent dispatch.
    const aggregate = buffered.length > 1 && buffered.slice(0, -1).every((item) => item.message.senderId === message.senderId)
      ? { ...message, text: buffered.map((item) => item.message.text.trim()).filter(Boolean).join("\n") }
      : message;
    const existing = this.pending.get(message.groupId);
    existing?.abort();

    const controller = new AbortController();
    this.pending.set(message.groupId, controller);
    const revision = this.state.revision;
    const groupRevision = group.revision;
    try {
      const decision = group.mode === "RULE"
        ? this.options.rule?.(structuredClone(aggregate), { ...group }) ?? { action: "IGNORE" as const, reason: "No matching deterministic rule" }
        : await this.options.decide(structuredClone(aggregate), { ...group });
      this.options.onMessage?.(structuredClone(aggregate), { ...group });
      if (controller.signal.aborted || !this.authorizedNow(message.groupId, revision, groupRevision)) {
        return this.log("dispatch.cancelled", message);
      }
      if (decision.action === "IGNORE" || decision.action === "WAIT") return this.log(`decision.${decision.action.toLowerCase()}`, message);
      if (decision.action === "ESCALATE") return this.log("decision.escalate", message);
      if (decision.action === "APPROVAL_REQUIRED" || group.mode === "APPROVAL") {
        if ("text" in decision) this.options.approvals?.create({ id: `approval:${message.groupId}:${message.id}`, groupId: message.groupId, sourceMessageId: message.id, draftText: decision.text, context: this.options.context?.recentContext(message.groupId, 8).map((item) => `${item.senderId}: ${item.content}`) ?? [], expiresAt: Date.now() + 15 * 60_000 });
        return this.log("approval.required", message);
      }
      if (group.mode !== "SMART" && group.mode !== "RULE" && group.mode !== "MENTION") return this.log("dispatch.blocked.mode", message);
      if (!decision.text.trim() || decision.text.length > 1_000) return this.log("dispatch.invalid_text", message);

      // Revalidate immediately before handing to gateway. No retry on ambiguous outcome.
      if (!this.authorizedNow(message.groupId, revision, groupRevision)) return this.log("dispatch.cancelled", message);
      const now = Date.now();
      const groupTimes = (this.groupReplyTimes.get(message.groupId) ?? []).filter((time) => now - time < 60 * 60_000);
      const globalTimes = this.globalReplyTimes.filter((time) => now - time < 60 * 60_000);
      if (now - (this.lastReplyAt.get(message.groupId) ?? 0) < 30_000 || groupTimes.length >= 10 || globalTimes.length >= 40) return this.log("dispatch.rate_limited", message);
      const outboundKey = `aeris:${message.groupId}:${message.id}`;
      if (this.options.outbound && !this.options.outbound.create({ key: outboundKey, groupId: message.groupId, sourceMessageId: message.id })) return this.log("dispatch.duplicate", message);
      const result = await this.gateway.send({
        groupId: message.groupId,
        text: `${decision.text.trim()}\n\n— Aeris (automated)`,
        ...(message.id ? { replyToId: message.id } : {}),
        idempotencyKey: outboundKey,
      });
      this.options.outbound?.setOutboundStatus(outboundKey, result === "sent" ? "SENT" : "UNKNOWN");
      if (result === "sent") {
        this.lastReplyAt.set(message.groupId, now);
        groupTimes.push(now); this.groupReplyTimes.set(message.groupId, groupTimes);
        this.globalReplyTimes.push(now);
      }
      this.options.context?.addContext(message.groupId, message.id, message.senderId, message.text);
      this.log(result === "sent" ? "dispatch.sent" : "dispatch.unknown_no_retry", message);
    } catch {
      const outboundKey = `aeris:${message.groupId}:${message.id}`;
      this.options.outbound?.setOutboundStatus(outboundKey, "UNKNOWN");
      this.log("decision.failed_closed", message);
    } finally {
      if (this.pending.get(message.groupId) === controller) this.pending.delete(message.groupId);
    }
  }

  private authorizedNow(groupId: string, revision: number, groupRevision: number): boolean {
    const group = this.groups.get(groupId);
    return this.state.enabled && !this.state.killed && this.state.connected && this.state.revision === revision
      && Boolean(group?.enabled && group.mode !== "OFF" && group.revision === groupRevision)
      && !(this.options.takeover?.isActive(groupId) ?? false);
  }

  private isValidMessage(message: IncomingMessage): boolean {
    return Boolean(message && typeof message.id === "string" && message.id.length > 0 && message.id.length <= 256
      && typeof message.groupId === "string" && message.groupId.length > 0 && message.groupId.length <= 256
      && typeof message.senderId === "string" && message.senderId.length <= 256
      && typeof message.text === "string" && message.text.length <= 20_000
      && Number.isFinite(message.timestamp) && typeof message.isGroup === "boolean"
      && typeof message.senderIsSelf === "boolean" && typeof message.mentionOwner === "boolean");
  }

  private remember(id: string): void {
    this.seen.set(id, Date.now());
    while (this.seen.size > this.maxSeenIds) {
      const oldest = this.seen.keys().next().value as string | undefined;
      if (oldest === undefined) break;
      this.seen.delete(oldest);
    }
  }

  private cancelPending(groupId?: string): void {
    for (const [id, controller] of this.pending) {
      if (!groupId || groupId === id) {
        controller.abort();
        this.pending.delete(id);
      }
    }
    if (!groupId) this.recentMessages.clear();
    else this.recentMessages.delete(groupId);
  }

  private log(kind: string, message?: IncomingMessage): void {
    const event = { kind, ...(message ? { groupId: message.groupId, messageId: message.id } : {}) };
    try { this.options.onEvent?.(event); } catch { /* observability must not change send safety */ }
    try { this.options.audit?.record(event); } catch { /* fail-safe event processing is independent of audit I/O */ }
  }
}
