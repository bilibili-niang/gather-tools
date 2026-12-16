//! invoke 薄层：参数转发给 openit-core，不掺业务逻辑（技术选型 §5 commands/ 职责）
//!
//! 骨架期同步命令：mmap 读 + 首屏解码为毫秒级，阻塞窗口可忽略；
//! 索引推进由前端轮询 `advance_index`（每轮 8MB），GB 文件后台渐进完成。

use std::sync::Mutex;

use tauri::State;

use openit_core::history::{HistoryEntry, HistoryStore};
use openit_core::protocol::{IndexProgress, LineData, SearchResult, SessionOpened};
use openit_core::search::SearchCursor;
use openit_core::session::{SessionManager, INDEX_CHUNK_BYTES};
use openit_core::settings::SettingsStore;

pub struct AppState(
    pub Mutex<SessionManager>,
    pub HistoryStore,
    pub SettingsStore,
);

/// 读取设置项。返回原始 JSON 字符串；不存在返回 null。
#[tauri::command]
#[specta::specta]
pub fn settings_get(state: State<'_, AppState>, key: String) -> Result<Option<String>, String> {
    state.2.get(&key).map_err(|e| e.to_string())
}

/// 写入设置项。value 为 JSON 字符串，由调用方按 key 契约序列化。
#[tauri::command]
#[specta::specta]
pub fn settings_set(state: State<'_, AppState>, key: String, value: String) -> Result<(), String> {
    state.2.set(&key, &value).map_err(|e| e.to_string())
}

#[tauri::command]
#[specta::specta]
pub fn open_session(
    state: State<'_, AppState>,
    path: String,
    encoding: Option<String>,
) -> Result<SessionOpened, String> {
    let mut mgr = state.0.lock().expect("AppState 中毒");
    mgr.open(std::path::Path::new(&path), encoding.as_deref())
        .map_err(|e| e.to_string())
}

#[tauri::command]
#[specta::specta]
pub fn read_lines(
    state: State<'_, AppState>,
    session_id: u64,
    start_line: u64,
    count: u64,
) -> Result<Vec<LineData>, String> {
    let mut mgr = state.0.lock().expect("AppState 中毒");
    let session = mgr.get(session_id).map_err(|e| e.to_string())?;
    let mut sess = session.lock().expect("Session 中毒");
    Ok(sess.read_lines(start_line, count))
}

/// 推进一个索引扫描块（前端轮询调用直到 done）
#[tauri::command]
#[specta::specta]
pub fn advance_index(state: State<'_, AppState>, session_id: u64) -> Result<IndexProgress, String> {
    let mut mgr = state.0.lock().expect("AppState 中毒");
    let session = mgr.get(session_id).map_err(|e| e.to_string())?;
    let mut sess = session.lock().expect("Session 中毒");
    Ok(sess.advance_index(INDEX_CHUNK_BYTES))
}

/// 流式搜索一轮（pos 为上次 scannedTo）
#[tauri::command]
#[specta::specta]
pub fn search_session(
    state: State<'_, AppState>,
    session_id: u64,
    query: String,
    pos: u64,
    budget: u64,
    max_hits: u32,
) -> Result<SearchResult, String> {
    let mut mgr = state.0.lock().expect("AppState 中毒");
    let session = mgr.get(session_id).map_err(|e| e.to_string())?;
    let sess = session.lock().expect("Session 中毒");
    let mut cursor = SearchCursor { pos };
    Ok(sess.search(&query, &mut cursor, budget, max_hits as usize))
}

/// 容器格式整文件字节（word/xmind 等前端解析用）；上限 50MB，超限显式报错。
/// 同时是 hex 视图数据源（读取会话原始字节区间）
#[tauri::command]
#[specta::specta]
pub fn read_file_bytes(state: State<'_, AppState>, session_id: u64) -> Result<Vec<u8>, String> {
    const MAX_CONTAINER_BYTES: u64 = 50 * 1024 * 1024;
    let mut mgr = state.0.lock().expect("AppState 中毒");
    let session = mgr.get(session_id).map_err(|e| e.to_string())?;
    let sess = session.lock().expect("Session 中毒");
    if sess.bytes().len() as u64 > MAX_CONTAINER_BYTES {
        return Err(format!(
            "文件 {} MB 超过容器解析上限 50 MB",
            sess.bytes().len() / 1024 / 1024
        ));
    }
    Ok(sess.bytes().to_vec())
}

#[tauri::command]
#[specta::specta]
pub fn read_bytes(
    state: State<'_, AppState>,
    session_id: u64,
    offset: u64,
    len: u64,
) -> Result<Vec<u8>, String> {
    let mut mgr = state.0.lock().expect("AppState 中毒");
    let session = mgr.get(session_id).map_err(|e| e.to_string())?;
    let sess = session.lock().expect("Session 中毒");
    Ok(sess.read_bytes(offset, len).to_vec())
}

#[tauri::command]
#[specta::specta]
pub fn close_session(state: State<'_, AppState>, session_id: u64) -> Result<(), String> {
    let mut mgr = state.0.lock().expect("AppState 中毒");
    mgr.close(session_id); // 幂等（LRU 淘汰后再关是正常状态）
    Ok(())
}

// ---- MRU 历史（rusqlite 落库，骨架期 localStorage 的正式替换） ----

#[tauri::command]
#[specta::specta]
pub fn history_list(state: State<'_, AppState>) -> Result<Vec<HistoryEntry>, String> {
    state.1.list().map_err(|e| format!("历史库读取失败: {e}"))
}

#[tauri::command]
#[specta::specta]
pub fn history_touch(
    state: State<'_, AppState>,
    path: String,
    name: String,
    size: u64,
) -> Result<(), String> {
    state
        .1
        .touch(&path, &name, size)
        .map_err(|e| format!("历史写入失败: {e}"))
}

#[tauri::command]
#[specta::specta]
pub fn history_remove(state: State<'_, AppState>, path: String) -> Result<(), String> {
    state
        .1
        .remove(&path)
        .map_err(|e| format!("历史移除失败: {e}"))
}

#[tauri::command]
#[specta::specta]
pub fn history_clear(state: State<'_, AppState>) -> Result<(), String> {
    state.1.clear().map_err(|e| format!("历史清空失败: {e}"))
}

#[tauri::command]
#[specta::specta]
pub fn history_toggle_pin(state: State<'_, AppState>, path: String) -> Result<bool, String> {
    state
        .1
        .toggle_pin(&path)
        .map_err(|e| format!("固定切换失败: {e}"))
}

#[tauri::command]
#[specta::specta]
pub fn history_mark_missing(
    state: State<'_, AppState>,
    paths: Vec<String>,
    missing: bool,
) -> Result<(), String> {
    state
        .1
        .mark_missing(&paths, missing)
        .map_err(|e| format!("断链标记失败: {e}"))
}

/// 首启动 argv 文件参数的寄存处（Rust setup 存入，前端 mount 后主动拉取）
pub struct StartupFiles(pub Mutex<Option<Vec<String>>>);

/// 一次性取走首启动文件列表（emit 在 dev 冷启动早于前端 mount 会丢，改拉取模型）；
/// 二次启动的单实例转发仍走事件（彼时前端必已监听）。空启动返回空数组。
#[tauri::command]
#[specta::specta]
pub fn startup_files_take(state: State<'_, StartupFiles>) -> Vec<String> {
    state
        .0
        .lock()
        .expect("StartupFiles 中毒")
        .take()
        .unwrap_or_default()
}

/// 路径存在性探测（会话恢复前置：文件已删/移动时不该再 mmap 开会话，
/// 前端据此把恢复标签标成「文件丢失」错误态，而不是吞一条系统错误）
#[tauri::command]
#[specta::specta]
pub fn path_exists(path: String) -> bool {
    std::path::Path::new(&path).exists()
}
