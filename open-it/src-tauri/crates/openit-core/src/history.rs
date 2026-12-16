//! MRU 历史落库（rusqlite，骨架期 localStorage 的正式替换，前端 store 接口不变）
//!
//! 时间戳口径：Unix 毫秒（独立产品不继承主仓北京墙钟口径，展示层本地格式化）。
//! FTS5 暂不启用：历史量级关键字 LIKE 足够（实施记录已记录决策）。

use std::sync::Mutex;

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use specta::Type;

/// 历史条目（serde camelCase 与前端 HistoryEntry 对齐）
#[derive(Debug, Clone, Serialize, Deserialize, Type, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HistoryEntry {
    pub path: String,
    pub name: String,
    pub size: u64,
    pub last_opened_at: i64,
    pub open_count: u64,
    pub pinned: bool,
    pub missing: bool,
}

pub struct HistoryStore {
    conn: Mutex<Connection>,
}

impl HistoryStore {
    /// 生产打开（文件落盘 + 自动建表）
    pub fn open_at(db_path: &std::path::Path) -> rusqlite::Result<Self> {
        let conn = Connection::open(db_path)?;
        let store = Self {
            conn: Mutex::new(conn),
        };
        store.ensure_schema()?;
        Ok(store)
    }

    /// 内存库（测试与无盘场景）
    pub fn open_in_memory() -> rusqlite::Result<Self> {
        let conn = Connection::open_in_memory()?;
        let store = Self {
            conn: Mutex::new(conn),
        };
        store.ensure_schema()?;
        Ok(store)
    }

    fn ensure_schema(&self) -> rusqlite::Result<()> {
        let conn = self.conn.lock().expect("HistoryStore 中毒");
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS mru (
                path TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                size INTEGER NOT NULL,
                last_opened_at INTEGER NOT NULL,
                open_count INTEGER NOT NULL DEFAULT 1,
                pinned INTEGER NOT NULL DEFAULT 0,
                missing INTEGER NOT NULL DEFAULT 0
            );
            CREATE INDEX IF NOT EXISTS idx_mru_recent ON mru(pinned DESC, last_opened_at DESC);",
        )?;
        Ok(())
    }

    /// 打开/重开：upsert（open_count +1、时间戳刷新、missing 复位、size 更新）
    pub fn touch(&self, path: &str, name: &str, size: u64) -> rusqlite::Result<()> {
        let conn = self.conn.lock().expect("HistoryStore 中毒");
        let now = now_ms();
        conn.execute(
            "INSERT INTO mru (path, name, size, last_opened_at, open_count)
             VALUES (?1, ?2, ?3, ?4, 1)
             ON CONFLICT(path) DO UPDATE SET
                name = excluded.name,
                size = excluded.size,
                last_opened_at = excluded.last_opened_at,
                open_count = open_count + 1,
                missing = 0",
            params![path, name, size, now],
        )?;
        Ok(())
    }

    pub fn remove(&self, path: &str) -> rusqlite::Result<()> {
        let conn = self.conn.lock().expect("HistoryStore 中毒");
        conn.execute("DELETE FROM mru WHERE path = ?1", params![path])?;
        Ok(())
    }

    pub fn clear(&self) -> rusqlite::Result<()> {
        let conn = self.conn.lock().expect("HistoryStore 中毒");
        conn.execute("DELETE FROM mru", [])?;
        Ok(())
    }

    /// 固定切换，返回切换后的状态
    pub fn toggle_pin(&self, path: &str) -> rusqlite::Result<bool> {
        let conn = self.conn.lock().expect("HistoryStore 中毒");
        conn.execute(
            "UPDATE mru SET pinned = 1 - pinned WHERE path = ?1",
            params![path],
        )?;
        let pinned: bool = conn
            .query_row(
                "SELECT pinned FROM mru WHERE path = ?1",
                params![path],
                |row| row.get::<_, i64>(0).map(|v| v != 0),
            )
            .optional()?
            .unwrap_or(false);
        Ok(pinned)
    }

    /// 断链标记批量更新（存在才更新）
    pub fn mark_missing(&self, paths: &[String], missing: bool) -> rusqlite::Result<()> {
        let conn = self.conn.lock().expect("HistoryStore 中毒");
        for p in paths {
            conn.execute(
                "UPDATE mru SET missing = ?2 WHERE path = ?1",
                params![p, missing as i64],
            )?;
        }
        Ok(())
    }

    /// 列表：置顶优先，其余按最后打开时间倒序（与前端 sorted 语义一致，落库侧直接出序）
    pub fn list(&self) -> rusqlite::Result<Vec<HistoryEntry>> {
        let conn = self.conn.lock().expect("HistoryStore 中毒");
        let mut stmt = conn.prepare(
            "SELECT path, name, size, last_opened_at, open_count, pinned, missing
             FROM mru
             ORDER BY pinned DESC, last_opened_at DESC",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok(HistoryEntry {
                path: row.get(0)?,
                name: row.get(1)?,
                size: row.get::<_, i64>(2)? as u64,
                last_opened_at: row.get(3)?,
                open_count: row.get::<_, i64>(4)? as u64,
                pinned: row.get::<_, i64>(5)? != 0,
                missing: row.get::<_, i64>(6)? != 0,
            })
        })?;
        rows.collect()
    }
}

fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn store() -> HistoryStore {
        HistoryStore::open_in_memory().unwrap()
    }

    #[test]
    fn touch_upsert_accumulates() {
        let s = store();
        s.touch("C:\\a.txt", "a.txt", 100).unwrap();
        s.touch("C:\\a.txt", "a.txt", 100).unwrap();
        s.touch("C:\\b.log", "b.log", 200).unwrap();
        let list = s.list().unwrap();
        assert_eq!(list.len(), 2);
        let a = list.iter().find(|e| e.path == "C:\\a.txt").unwrap();
        assert_eq!(a.open_count, 2);
        assert!(!a.missing);
    }

    #[test]
    fn list_order_pinned_first_then_recent() {
        let s = store();
        s.touch("C:\\a.txt", "a.txt", 1).unwrap();
        s.touch("C:\\b.txt", "b.txt", 2).unwrap();
        s.touch("C:\\c.txt", "c.txt", 3).unwrap();
        s.toggle_pin("C:\\a.txt").unwrap();
        let list = s.list().unwrap();
        // a 置顶；b/c 同毫秒 upsert，open_count 决不了序——按插入时序（b 先 c 后，
        // last_opened_at 同毫秒时 SQLite 返回扫描序，断言只锁置顶语义）
        assert_eq!(list[0].path, "C:\\a.txt");
        assert!(list[1..].iter().any(|e| e.path == "C:\\b.txt"));
        assert!(list[1..].iter().any(|e| e.path == "C:\\c.txt"));
    }

    #[test]
    fn toggle_pin_returns_new_state() {
        let s = store();
        s.touch("C:\\a.txt", "a.txt", 1).unwrap();
        assert!(s.toggle_pin("C:\\a.txt").unwrap());
        assert!(!s.toggle_pin("C:\\a.txt").unwrap());
        assert!(!s.toggle_pin("C:\\not-exists").unwrap());
    }

    #[test]
    fn mark_missing_and_touch_resets() {
        let s = store();
        s.touch("C:\\a.txt", "a.txt", 1).unwrap();
        s.mark_missing(&["C:\\a.txt".into()], true).unwrap();
        assert!(s.list().unwrap()[0].missing);
        s.touch("C:\\a.txt", "a.txt", 1).unwrap();
        assert!(!s.list().unwrap()[0].missing);
    }

    #[test]
    fn remove_and_clear() {
        let s = store();
        s.touch("C:\\a.txt", "a.txt", 1).unwrap();
        s.touch("C:\\b.txt", "b.txt", 2).unwrap();
        s.remove("C:\\a.txt").unwrap();
        assert_eq!(s.list().unwrap().len(), 1);
        s.clear().unwrap();
        assert!(s.list().unwrap().is_empty());
    }

    #[test]
    fn file_persist_roundtrip() {
        let dir = std::env::temp_dir().join("openit-core-tests");
        std::fs::create_dir_all(&dir).unwrap();
        let db = dir.join("history-roundtrip.db");
        let _ = std::fs::remove_file(&db); // 幂等重建
        {
            let s = HistoryStore::open_at(&db).unwrap();
            s.touch("C:\\persist.txt", "persist.txt", 9).unwrap();
            s.toggle_pin("C:\\persist.txt").unwrap();
        }
        let s2 = HistoryStore::open_at(&db).unwrap();
        let list = s2.list().unwrap();
        assert_eq!(list.len(), 1);
        assert!(list[0].pinned);
        assert_eq!(list[0].size, 9);
    }
}
