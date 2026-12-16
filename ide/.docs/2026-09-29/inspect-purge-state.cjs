const { DatabaseSync } = require("node:sqlite");
const { homedir } = require("node:os");
const { join } = require("node:path");

const idx = new DatabaseSync(join(homedir(), ".zcode", "v2", "tasks-index.sqlite"), {
  readOnly: true,
});
const cutoff = Date.now() - 5 * 24 * 3600 * 1000;

// 与 adapter 完全一致：按 workspace_key 精确匹配（identity 为空时退化为 path）
const keys = idx
  .prepare("SELECT DISTINCT workspace_key FROM tasks WHERE workspace_path LIKE '%frontAndBehind%'")
  .all()
  .map((r) => r.workspace_key);
console.log("workspace_key 个数:", keys.length, JSON.stringify(keys));

for (const key of keys) {
  const total = idx.prepare("SELECT COUNT(1) n FROM tasks WHERE workspace_key = ?").get(key).n;
  const stale = idx
    .prepare(
      "SELECT COUNT(1) n FROM tasks WHERE workspace_key = ? AND deleted=0 AND pinned=0 AND unread_at IS NULL AND task_status='completed' AND cron_automation_id IS NULL AND off_peak_task_id IS NULL AND updated_at < ?",
    )
    .get(key, cutoff).n;
  const staleArchived = idx
    .prepare(
      "SELECT COUNT(1) n FROM tasks WHERE workspace_key = ? AND deleted=0 AND pinned=0 AND unread_at IS NULL AND task_status='completed' AND cron_automation_id IS NULL AND off_peak_task_id IS NULL AND updated_at < ? AND archived=1",
    )
    .get(key, cutoff).n;
  console.log(
    `key=${key} 总数=${total} 候选(含归档)=${stale} 其中已归档=${staleArchived}`,
  );
}
idx.close();
