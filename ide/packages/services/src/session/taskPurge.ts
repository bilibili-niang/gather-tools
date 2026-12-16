/* 物理清理一个 task 的磁盘足迹：CLI 会话库行、model-io 轨迹、legacy 快照。
 * 编排入口在 zcodeTaskServiceAdapter.purgeTasksOlderThan；索引侧只写墓碑（见 taskIndexRepo）。 */
import { existsSync } from "node:fs";
import { rm, unlink } from "node:fs/promises";
import { homedir } from "node:os";
import { createRequire } from "node:module";
import { join } from "node:path";

import { resolveModelIODirs, sanitizeSessionSegment } from "#src/zcode-agent/modelTrajectoryFileTail.js";
import { getTaskSessionDir } from "#src/paths.js";

const require = createRequire(import.meta.url);
const { DatabaseSync } = require("node:sqlite") as typeof import("node:sqlite");

/** 与 apps/zcode-cli/packages/adapters/src/storage/session-store/paths.ts 的 getDefaultSessionDbPath() 保持一致；改一处必须同步另一处。 */
export function resolveCliSessionDbPath(): string {
  return join(homedir(), ".zcode", "cli", "db", "db.sqlite");
}

interface SessionForeignKeyRow {
  table: string;
  from: string;
  to: string | null;
  on_delete: string | null;
}

function quoteIdentifier(identifier: string): string {
  return `"${identifier.replace(/"/g, '""')}"`;
}

/**
 * 从 CLI 会话库物理删除指定 session（taskId === sessionId）及其行。
 *
 * 为什么由 host 侧直接写 CLI 库：该库本来就是多个 agent 进程共享的 WAL SQLite
 * （见 sqlite-session-store.ts 的 timeout 注释），目标行属于已结束会话，与活跃
 * 会话的写入没有应用层冲突；走 v4 协议反而要求目标会话所在 agent 在线，语义不匹配。
 *
 * 清理策略（不依赖 PRAGMA foreign_keys，node:sqlite 默认关闭）：
 * - 动态发现所有 references session(id) 的列：ON DELETE CASCADE → DELETE，SET NULL → UPDATE NULL，
 *   这样 CLI 后续迁移新增的关联表无需同步这里；
 * - part.session_id 没有 FK 声明（migrations.ts part 表），动态发现不到，必须手动删；
 * - input_history.session_id 也没有 FK，但它是跨会话共享的用户输入历史而非对话内容，保留不删。
 */
export function purgeCliSessionRows(
  taskIds: string[],
  options: { busyTimeoutMs?: number; dbPath?: string } = {},
): { deletedSessions: number } {
  if (taskIds.length === 0) {
    return { deletedSessions: 0 };
  }
  // dbPath 覆盖仅供测试注入隔离库；生产路径必须与 CLI getDefaultSessionDbPath() 同源（homedir 不读 HOME env）。
  const dbPath = options.dbPath ?? resolveCliSessionDbPath();
  if (!existsSync(dbPath)) {
    return { deletedSessions: 0 };
  }
  // timeout 在首条语句前生效，host 与 agent 进程并发写时靠 busy timeout 排队。
  const db = new DatabaseSync(dbPath, { timeout: options.busyTimeoutMs ?? 5_000 });
  try {
    const placeholders = taskIds.map(() => "?").join(", ");
    const args = [...taskIds];
    const tables = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
      )
      .all() as Array<{ name: string }>;
    db.exec("BEGIN IMMEDIATE");
    try {
      for (const { name: tableName } of tables) {
        const quotedTable = quoteIdentifier(tableName);
        const foreignKeys = db
          .prepare(`PRAGMA foreign_key_list(${quotedTable})`)
          .all() as unknown as SessionForeignKeyRow[];
        for (const foreignKey of foreignKeys) {
          if (foreignKey.table !== "session" || foreignKey.to !== "id") {
            continue;
          }
          const quotedColumn = quoteIdentifier(foreignKey.from);
          if ((foreignKey.on_delete ?? "").toUpperCase() === "SET NULL") {
            db.prepare(
              `UPDATE ${quotedTable} SET ${quotedColumn} = NULL WHERE ${quotedColumn} IN (${placeholders})`,
            )
              .run(...args);
          } else {
            db.prepare(
              `DELETE FROM ${quotedTable} WHERE ${quotedColumn} IN (${placeholders})`,
            )
              .run(...args);
          }
        }
      }
      // part.session_id 无外键声明，动态发现不到（见函数注释）。
      db.prepare(`DELETE FROM part WHERE session_id IN (${placeholders})`).run(...args);
      const result = db
        .prepare(`DELETE FROM session WHERE id IN (${placeholders})`)
        .run(...args);
      db.exec("COMMIT");
      return { deletedSessions: Number(result.changes) };
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  } finally {
    db.close();
  }
}

/** 删除 model-io 轨迹文件（~/.zcode/cli/{debug,rollout}/model-io-<sanitized>.jsonl），返回实际删除数。 */
export async function deleteModelIoFiles(taskIds: string[]): Promise<number> {
  const dirs = resolveModelIODirs();
  let deletedCount = 0;
  for (const taskId of taskIds) {
    const fileName = `model-io-${sanitizeSessionSegment(taskId) || "no-session"}.jsonl`;
    for (const dir of dirs) {
      try {
        await unlink(join(dir, fileName));
        deletedCount += 1;
      } catch {
        // 文件不存在或不可删都不阻塞批次；GB 级轨迹缺失等价于已清理。
      }
    }
  }
  return deletedCount;
}

/** 删除 legacy 会话快照（仅 Claude 导入任务存在），文件缺失时静默跳过。 */
export async function deleteLegacyTaskSnapshots(
  params: { workspacePath: string; workspaceIdentity?: string },
  taskIds: string[],
): Promise<void> {
  const sessionDir = getTaskSessionDir(params.workspacePath, params.workspaceIdentity);
  if (!existsSync(sessionDir) || taskIds.length === 0) {
    return;
  }
  await Promise.allSettled(
    taskIds.flatMap((taskId) => [
      rm(join(sessionDir, `${taskId}.json`), { force: true }),
      rm(join(sessionDir, `${taskId}.deleted.json`), { force: true }),
    ]),
  );
}
