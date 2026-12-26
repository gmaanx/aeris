import { describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DurableMessageRepository, GroupRepository, openDatabase } from "../src/database/store.js";

describe("group persistence", () => {
  it("stores groups disabled by default and persists config revisions", () => {
    const dir = mkdtempSync(join(tmpdir(), "aeris-test-"));
    const file = join(dir, "state.sqlite");
    try {
      const db = openDatabase(file);
      const repo = new GroupRepository(db);
      db.prepare("INSERT INTO groups(id, name) VALUES (?, ?)").run("group-id-1", "Friends");
      expect(repo.get("group-id-1")).toMatchObject({ enabled: false, mode: "OFF", externalAiAllowed: false });
      repo.upsert({ id: "group-id-1", name: "Friends", mode: "APPROVAL", enabled: true, externalAiAllowed: false });
      db.close();
      const reopened = openDatabase(file);
      expect(new GroupRepository(reopened).get("group-id-1")).toMatchObject({ enabled: true, mode: "APPROVAL", revision: 1 });
      new GroupRepository(reopened).disableAll();
      expect(new GroupRepository(reopened).get("group-id-1")).toMatchObject({ enabled: false, mode: "OFF" });
      reopened.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("durably deduplicates messages and expires approval drafts", () => {
    const dir = mkdtempSync(join(tmpdir(), "aeris-test-"));
    const db = openDatabase(join(dir, "state.sqlite"));
    try {
      const repo = new DurableMessageRepository(db);
      expect(repo.claimMessage("m1", "g1", 10)).toBe(true);
      expect(repo.claimMessage("m1", "g1", 11)).toBe(false);
      repo.createApproval({ id: "a1", groupId: "g1", sourceMessageId: "m1", draftText: "nháp", context: ["xin chào"], expiresAt: 20, now: 10 });
      expect(repo.listApprovals(15)).toHaveLength(1);
      expect(repo.listApprovals(21)).toHaveLength(0);
      expect(repo.resolveApproval("a1", true, 22)).toBe(false);
    } finally { db.close(); rmSync(dir, { recursive: true, force: true }); }
  });

  it("reopens the same schema without losing durable state or migrations", () => {
    const dir = mkdtempSync(join(tmpdir(), "aeris-migration-"));
    const file = join(dir, "state.sqlite");
    try {
      const first = openDatabase(file);
      const repo = new DurableMessageRepository(first);
      repo.record({ kind: "provider.outage", groupId: "g1" }, 100);
      repo.claimMessage("m1", "g1", 101);
      expect((first.prepare("SELECT version FROM schema_migrations ORDER BY version").all() as Array<{ version: number }>).map((row) => row.version)).toEqual([1]);
      first.close();

      const second = openDatabase(file);
      expect(new DurableMessageRepository(second).logs()).toEqual([
        { kind: "provider.outage", groupId: "g1", messageId: null, createdAt: 100 },
      ]);
      expect((second.prepare("SELECT COUNT(*) AS count FROM processed_messages").get() as { count: number }).count).toBe(1);
      second.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
