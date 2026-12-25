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
