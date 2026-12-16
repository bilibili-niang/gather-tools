import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { purgeCliSessionRows } from "../src/session/taskPurge.js";

/**
 * 用最小 schema 复刻 CLI 会话库的关键约束：
 * message/task_link 子行经外键声明动态发现后删除；part.session_id 无 FK 需手动删；
 * input_history 是跨会话输入历史，必须保留；set null 外键置空而非删除。
 */
function createFixtureDb(dbPath: string): void {
  const db = new DatabaseSync(dbPath);
  db.exec(`
    create table session (id text primary key);
    create table message (id text primary key, session_id text not null references session(id) on delete cascade);
    create table part (id text primary key, session_id text not null);
    create table session_task_link (
      id text primary key,
      parent_session_id text references session(id) on delete set null,
      child_session_id text references session(id) on delete cascade
    );
    create table input_history (id text primary key, session_id text);
  `);
  const insert = (sql: string, ...args: string[]) => db.prepare(sql).run(...args);
  insert("insert into session (id) values (?)", "task-keep");
  insert("insert into session (id) values (?)", "task-purge");
  insert("insert into message (id, session_id) values (?, ?)", "m-purge", "task-purge");
  insert("insert into part (id, session_id) values (?, ?)", "p-purge", "task-purge");
  insert("insert into part (id, session_id) values (?, ?)", "p-keep", "task-keep");
  insert(
    "insert into session_task_link (id, parent_session_id, child_session_id) values (?, ?, ?)",
    "link-child",
    "task-keep",
    "task-purge",
  );
  insert(
    "insert into session_task_link (id, parent_session_id, child_session_id) values (?, ?, ?)",
    "link-parent",
    "task-purge",
    "task-keep",
  );
  insert("insert into input_history (id, session_id) values (?, ?)", "ih-purge", "task-purge");
  db.close();
}

test("purgeCliSessionRows 物理删除目标 session 及其行，保留输入历史与其它会话", async () => {
  const dir = await mkdtemp(join(tmpdir(), "zcode-task-purge-test-"));
  try {
    // purgeCliSessionRows 按 homedir 定位 CLI 库；测试内固定 HOME 指向隔离目录。
    const previousHome = process.env.HOME;
    process.env.HOME = dir;
    const dbPath = join(dir, ".zcode", "cli", "db", "db.sqlite");
    await mkdir(dirname(dbPath), { recursive: true });
    createFixtureDb(dbPath);
    try {
      const result = purgeCliSessionRows(["task-purge"], { dbPath });
      assert.equal(result.deletedSessions, 1);
      const db = new DatabaseSync(dbPath);
      try {
        const scalar = (sql: string, ...args: string[]) =>
          (db.prepare(sql).get(...args) as { found: number } | undefined)?.found ?? 0;
        assert.equal(scalar("SELECT COUNT(1) AS found FROM session WHERE id = ?", "task-purge"), 0);
        assert.equal(scalar("SELECT COUNT(1) AS found FROM message WHERE session_id = ?", "task-purge"), 0);
        assert.equal(scalar("SELECT COUNT(1) AS found FROM part WHERE session_id = ?", "task-purge"), 0);
        assert.equal(scalar("SELECT COUNT(1) AS found FROM session WHERE id = ?", "task-keep"), 1);
        assert.equal(scalar("SELECT COUNT(1) AS found FROM part WHERE session_id = ?", "task-keep"), 1);
        // cascade 子表删除后，child 指向已删会话的 link 行一并消失。
        assert.equal(scalar("SELECT COUNT(1) AS found FROM session_task_link WHERE id = ?", "link-child"), 0);
        // set null 外键只置空，不删 link 行。
        const parentLink = db
          .prepare("SELECT parent_session_id FROM session_task_link WHERE id = ?")
          .get("link-parent") as { parent_session_id: string | null };
        assert.equal(parentLink.parent_session_id, null);
        // input_history 是跨会话输入历史，清理对话必须保留。
        assert.equal(scalar("SELECT COUNT(1) AS found FROM input_history WHERE session_id = ?", "task-purge"), 1);
      } finally {
        db.close();
      }
    } finally {
      if (previousHome === undefined) {
        delete process.env.HOME;
      } else {
        process.env.HOME = previousHome;
      }
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("purgeCliSessionRows 对不存在的目标幂等", async () => {
  const dir = await mkdtemp(join(tmpdir(), "zcode-task-purge-empty-"));
  try {
    const previousHome = process.env.HOME;
    process.env.HOME = dir;
    const dbPath = join(dir, ".zcode", "cli", "db", "db.sqlite");
    await mkdir(dirname(dbPath), { recursive: true });
    createFixtureDb(dbPath);
    try {
      const result = purgeCliSessionRows(["task-not-exists"], { dbPath });
      assert.equal(result.deletedSessions, 0);
    } finally {
      if (previousHome === undefined) {
        delete process.env.HOME;
      } else {
        process.env.HOME = previousHome;
      }
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
