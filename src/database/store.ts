import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

export function openDatabase(filename: string): Database.Database {
  mkdirSync(dirname(filename), { recursive: true, mode: 0o700 });
  const db = new Database(filename);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS groups (
      id TEXT PRIMARY KEY CHECK(length(id) BETWEEN 1 AND 256),
      name TEXT NOT NULL CHECK(length(name) <= 512),
      mode TEXT NOT NULL DEFAULT 'OFF' CHECK(mode IN ('OFF','MONITOR','MENTION','SMART','APPROVAL','RULE')),
      enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),
      external_ai_allowed INTEGER NOT NULL DEFAULT 0 CHECK(external_ai_allowed IN (0,1)),
      revision INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS processed_messages (
      id TEXT PRIMARY KEY,
      group_id TEXT NOT NULL,
      processed_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS processed_group_time ON processed_messages(group_id, processed_at);
    CREATE TABLE IF NOT EXISTS audit_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL,
      group_id TEXT,
      message_id TEXT,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS audit_created ON audit_events(created_at);
    CREATE TABLE IF NOT EXISTS outbound_messages (
      idempotency_key TEXT PRIMARY KEY,
      group_id TEXT NOT NULL,
      source_message_id TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('PENDING','SENT','UNKNOWN','FAILED')),
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS approvals (
      id TEXT PRIMARY KEY,
      group_id TEXT NOT NULL,
      source_message_id TEXT NOT NULL,
      draft_text TEXT NOT NULL CHECK(length(draft_text) <= 4000),
      context_json TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL CHECK(status IN ('PENDING','APPROVED','REJECTED','EXPIRED')),
      expires_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS approvals_pending_expiry ON approvals(status, expires_at);
    CREATE TABLE IF NOT EXISTS group_context (
      group_id TEXT NOT NULL,
      message_id TEXT NOT NULL,
      sender_id TEXT NOT NULL,
      content TEXT NOT NULL CHECK(length(content) <= 20000),
      created_at INTEGER NOT NULL,
      PRIMARY KEY(group_id, message_id)
    );
    CREATE INDEX IF NOT EXISTS context_group_time ON group_context(group_id, created_at);
    CREATE TABLE IF NOT EXISTS takeovers (
      group_id TEXT PRIMARY KEY,
      until_at INTEGER NOT NULL,
      reason TEXT NOT NULL
    );
    INSERT OR IGNORE INTO schema_migrations(version) VALUES (1);
  `);
  return db;
}

export interface StoredGroup {
  id: string;
  name: string;
  mode: "OFF" | "MONITOR" | "MENTION" | "SMART" | "APPROVAL" | "RULE";
  enabled: boolean;
  externalAiAllowed: boolean;
  revision: number;
}

export class GroupRepository {
  constructor(private readonly db: Database.Database) {}

  list(): StoredGroup[] {
    return this.db.prepare("SELECT id, name, mode, enabled, external_ai_allowed AS externalAiAllowed, revision FROM groups ORDER BY name COLLATE NOCASE")
      .all().map((row) => {
        const value = row as { id: string; name: string; mode: StoredGroup["mode"]; enabled: number; externalAiAllowed: number; revision: number };
        return { ...value, enabled: value.enabled === 1, externalAiAllowed: value.externalAiAllowed === 1 };
      });
  }

  get(id: string): StoredGroup | undefined {
    const row = this.db.prepare("SELECT id, name, mode, enabled, external_ai_allowed AS externalAiAllowed, revision FROM groups WHERE id = ?").get(id) as
      | { id: string; name: string; mode: StoredGroup["mode"]; enabled: number; externalAiAllowed: number; revision: number }
      | undefined;
    return row ? { ...row, enabled: row.enabled === 1, externalAiAllowed: row.externalAiAllowed === 1 } : undefined;
  }

  upsert(group: Omit<StoredGroup, "revision">): StoredGroup {
    this.db.prepare(`INSERT INTO groups(id, name, mode, enabled, external_ai_allowed, revision)
      VALUES (@id, @name, @mode, @enabled, @externalAiAllowed, 1)
      ON CONFLICT(id) DO UPDATE SET name=excluded.name, mode=excluded.mode, enabled=excluded.enabled,
        external_ai_allowed=excluded.external_ai_allowed, revision=groups.revision+1`)
      .run({ ...group, enabled: Number(group.enabled), externalAiAllowed: Number(group.externalAiAllowed) });
    return this.get(group.id)!;
  }

  disableAll(): void {
    this.db.prepare("UPDATE groups SET enabled = 0, mode = 'OFF', revision = revision + 1").run();
  }
}

export class DurableMessageRepository {
  constructor(private readonly db: Database.Database) {}
  record(event: { kind: string; groupId?: string; messageId?: string }, now = Date.now()): void {
    this.db.prepare("INSERT INTO audit_events(kind, group_id, message_id, created_at) VALUES (?, ?, ?, ?)")
      .run(event.kind.slice(0, 120), event.groupId ?? null, event.messageId ?? null, now);
  }
  claimMessage(id: string, groupId: string, now = Date.now()): boolean {
    return this.db.prepare("INSERT OR IGNORE INTO processed_messages(id, group_id, processed_at) VALUES (?, ?, ?)").run(id, groupId, now).changes === 1;
  }
  createOutbound(input: { key: string; groupId: string; sourceMessageId: string; now?: number }): boolean {
    const now = input.now ?? Date.now();
    return this.db.prepare("INSERT OR IGNORE INTO outbound_messages(idempotency_key, group_id, source_message_id, status, created_at, updated_at) VALUES (?, ?, ?, 'PENDING', ?, ?)")
      .run(input.key, input.groupId, input.sourceMessageId, now, now).changes === 1;
  }
  create(input: { key: string; groupId: string; sourceMessageId: string }): boolean {
    return this.createOutbound(input);
  }
  setOutboundStatus(key: string, status: "SENT" | "UNKNOWN" | "FAILED", now = Date.now()): void {
    this.db.prepare("UPDATE outbound_messages SET status=?, updated_at=? WHERE idempotency_key=?").run(status, now, key);
  }
  createApproval(input: { id: string; groupId: string; sourceMessageId: string; draftText: string; context: string[]; expiresAt: number; now?: number }): void {
    this.db.prepare("INSERT INTO approvals(id, group_id, source_message_id, draft_text, context_json, status, expires_at, created_at) VALUES (?, ?, ?, ?, ?, 'PENDING', ?, ?)")
      .run(input.id, input.groupId, input.sourceMessageId, input.draftText, JSON.stringify(input.context.slice(-8)), input.expiresAt, input.now ?? Date.now());
  }
  listApprovals(now = Date.now()): Array<{ id: string; groupId: string; sourceMessageId: string; draftText: string; context: string[]; expiresAt: number }> {
    this.expireApprovals(now);
    return (this.db.prepare("SELECT id, group_id AS groupId, source_message_id AS sourceMessageId, draft_text AS draftText, context_json AS contextJson, expires_at AS expiresAt FROM approvals WHERE status='PENDING' ORDER BY created_at").all() as Array<{ id: string; groupId: string; sourceMessageId: string; draftText: string; contextJson: string; expiresAt: number }>).map(({ contextJson, ...item }) => ({ ...item, context: JSON.parse(contextJson) as string[] }));
  }
  resolveApproval(id: string, approved: boolean, now = Date.now()): boolean {
    const result = this.db.prepare("UPDATE approvals SET status=? WHERE id=? AND status='PENDING' AND expires_at > ?").run(approved ? "APPROVED" : "REJECTED", id, now);
    return result.changes === 1;
  }
  expireApprovals(now = Date.now()): number {
    return this.db.prepare("UPDATE approvals SET status='EXPIRED' WHERE status='PENDING' AND expires_at <= ?").run(now).changes;
  }
  addContext(groupId: string, messageId: string, senderId: string, content: string, now = Date.now()): void {
    this.db.prepare("INSERT OR IGNORE INTO group_context(group_id, message_id, sender_id, content, created_at) SELECT ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM groups WHERE id=? AND enabled=1 AND mode!='OFF')")
      .run(groupId, messageId, senderId, content.slice(0, 20_000), now, groupId);
  }
  recentContext(groupId: string, limit = 20): Array<{ messageId: string; senderId: string; content: string; createdAt: number }> {
    const bounded = Math.max(1, Math.min(100, Math.trunc(limit)));
    return (this.db.prepare("SELECT message_id AS messageId, sender_id AS senderId, content, created_at AS createdAt FROM group_context WHERE group_id=? ORDER BY created_at DESC LIMIT ?").all(groupId, bounded) as Array<{ messageId: string; senderId: string; content: string; createdAt: number }>).reverse();
  }
  clearContext(groupId: string): number { return this.db.prepare("DELETE FROM group_context WHERE group_id=?").run(groupId).changes; }
  take(groupId: string, untilAt: number, reason: string): void {
    this.db.prepare("INSERT INTO takeovers(group_id, until_at, reason) VALUES (?, ?, ?) ON CONFLICT(group_id) DO UPDATE SET until_at=excluded.until_at, reason=excluded.reason").run(groupId, untilAt, reason.slice(0, 120));
  }
  resume(groupId: string): void { this.db.prepare("DELETE FROM takeovers WHERE group_id=?").run(groupId); }
  isActive(groupId: string, now = Date.now()): boolean {
    this.db.prepare("DELETE FROM takeovers WHERE until_at <= ?").run(now);
    return Boolean(this.db.prepare("SELECT 1 FROM takeovers WHERE group_id=? AND until_at>? ").get(groupId, now));
  }
  cleanup(retentionMs: number, now = Date.now()): { messages: number; context: number; audit: number } {
    const cutoff = now - Math.max(0, retentionMs);
    return {
      messages: this.db.prepare("DELETE FROM processed_messages WHERE processed_at < ?").run(cutoff).changes,
      context: this.db.prepare("DELETE FROM group_context WHERE created_at < ? OR NOT EXISTS (SELECT 1 FROM groups WHERE groups.id=group_context.group_id AND groups.enabled=1 AND groups.mode!='OFF')").run(cutoff).changes,
      audit: this.db.prepare("DELETE FROM audit_events WHERE created_at < ?").run(cutoff).changes,
    };
  }
  stats(): { received: number; outboundSent: number; ignored: number; pendingApprovals: number; totalApprovals: number } {
    const received = (this.db.prepare("SELECT COUNT(*) AS count FROM processed_messages").get() as { count: number }).count;
    const outboundSent = (this.db.prepare("SELECT COUNT(*) AS count FROM outbound_messages WHERE status='SENT'").get() as { count: number }).count;
    const pendingApprovals = (this.db.prepare("SELECT COUNT(*) AS count FROM approvals WHERE status='PENDING' AND expires_at > ?").get(Date.now()) as { count: number }).count;
    const totalApprovals = (this.db.prepare("SELECT COUNT(*) AS count FROM approvals").get() as { count: number }).count;
    const ignored = (this.db.prepare("SELECT COUNT(*) AS count FROM audit_events WHERE kind LIKE '%ignored%' OR kind LIKE '%blocked%'").get() as { count: number }).count;
    return { received, outboundSent, ignored, pendingApprovals, totalApprovals };
  }
  logs(limit = 50): Array<{ kind: string; groupId: string | null; messageId: string | null; createdAt: number }> {
    const bounded = Math.max(1, Math.min(200, Math.trunc(limit)));
    return this.db.prepare("SELECT kind, group_id AS groupId, message_id AS messageId, created_at AS createdAt FROM audit_events ORDER BY id DESC LIMIT ?").all(bounded) as Array<{ kind: string; groupId: string | null; messageId: string | null; createdAt: number }>;
  }
}
