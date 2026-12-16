//! 应用设置 KV 存储（设置页文档 §3：value 一律 JSON 字符串；Rust 启动同步可读
//! 是首帧主题注入的硬前提，ADR-010——localStorage 首帧前拿不到）。

use rusqlite::Connection;
use std::sync::Mutex;

pub const THEME_MODE_KEY: &str = "appearance.mode";

pub struct SettingsStore {
    conn: Mutex<Connection>,
}

impl SettingsStore {
    pub fn open_at(db_path: &std::path::Path) -> rusqlite::Result<Self> {
        let conn = Connection::open(db_path)?;
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS settings (
                key   TEXT PRIMARY KEY,
                value TEXT NOT NULL
            )",
        )?;
        Ok(Self {
            conn: Mutex::new(conn),
        })
    }

    pub fn open_in_memory() -> rusqlite::Result<Self> {
        let conn = Connection::open_in_memory()?;
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS settings (
                key   TEXT PRIMARY KEY,
                value TEXT NOT NULL
            )",
        )?;
        Ok(Self {
            conn: Mutex::new(conn),
        })
    }

    pub fn get(&self, key: &str) -> rusqlite::Result<Option<String>> {
        let conn = self.conn.lock().expect("settings lock poisoned");
        let mut stmt = conn.prepare("SELECT value FROM settings WHERE key = ?1")?;
        let mut rows = stmt.query([key])?;
        match rows.next()? {
            Some(row) => Ok(Some(row.get(0)?)),
            None => Ok(None),
        }
    }

    pub fn set(&self, key: &str, value: &str) -> rusqlite::Result<()> {
        let conn = self.conn.lock().expect("settings lock poisoned");
        conn.execute(
            "INSERT INTO settings(key, value) VALUES(?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            [key, value],
        )?;
        Ok(())
    }

    /// 主题三态（system | light | dark），契约默认 system（设置页清单 §1 外观组）。
    pub fn theme_mode(&self) -> rusqlite::Result<String> {
        match self.get(THEME_MODE_KEY)? {
            Some(v) if v == "light" || v == "dark" || v == "system" => Ok(v),
            // 库里出现契约外的值 = 数据被外部改坏，重置为默认（显式规则非静默吞）
            Some(other) => {
                eprintln!("settings: 未知的主题值 {other:?}，重置为 system");
                self.set(THEME_MODE_KEY, "system")?;
                Ok("system".to_string())
            }
            None => Ok("system".to_string()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn set_get_roundtrip() {
        let s = SettingsStore::open_in_memory().unwrap();
        assert_eq!(s.get("appearance.mode").unwrap(), None);
        s.set("appearance.mode", "dark").unwrap();
        assert_eq!(s.get("appearance.mode").unwrap(), Some("dark".into()));
        s.set("appearance.mode", "light").unwrap();
        assert_eq!(s.get("appearance.mode").unwrap(), Some("light".into()));
    }

    #[test]
    fn theme_mode_default_is_system() {
        let s = SettingsStore::open_in_memory().unwrap();
        assert_eq!(s.theme_mode().unwrap(), "system");
    }

    #[test]
    fn theme_mode_persists_across_reopen() {
        let dir = std::env::temp_dir().join("openit-settings-test");
        std::fs::create_dir_all(&dir).unwrap();
        let db = dir.join("s1.db");
        let _ = std::fs::remove_file(&db);
        {
            let s = SettingsStore::open_at(&db).unwrap();
            s.set(THEME_MODE_KEY, "dark").unwrap();
        }
        let s2 = SettingsStore::open_at(&db).unwrap();
        assert_eq!(s2.theme_mode().unwrap(), "dark");
    }

    #[test]
    fn unknown_theme_value_resets_to_system() {
        let s = SettingsStore::open_in_memory().unwrap();
        s.set(THEME_MODE_KEY, "hacker").unwrap();
        assert_eq!(s.theme_mode().unwrap(), "system");
        assert_eq!(s.get(THEME_MODE_KEY).unwrap(), Some("system".into()));
    }
}
