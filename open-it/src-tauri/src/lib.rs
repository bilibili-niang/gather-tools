//! Tauri 壳入口：插件装配 + tauri-specta 类型管线（ADR-001 壳交给 Tauri）
//!
//! 窗口由 Rust 侧创建（ADR-010 首帧防线）：setup 读 settings 库拿主题三态，
//! 建窗时设原生 theme 并注入 initialization_script——任何页面脚本之前锁死
//! data-mode/data-theme，深色用户冷启动零白闪。

mod commands;

use std::sync::Mutex;

use tauri::{Emitter, Manager};
use tauri_specta::{collect_commands, Builder};

pub fn run() {
    let builder = Builder::<tauri::Wry>::new().commands(collect_commands![
        commands::open_session,
        commands::read_lines,
        commands::advance_index,
        commands::search_session,
        commands::read_bytes,
        commands::read_file_bytes,
        commands::close_session,
        commands::history_list,
        commands::history_touch,
        commands::history_remove,
        commands::history_clear,
        commands::history_toggle_pin,
        commands::history_mark_missing,
        commands::settings_get,
        commands::settings_set,
        commands::startup_files_take,
        commands::path_exists,
    ]);

    // specta-typescript 0.0.13 硬禁 BigInt（u64 命令签名无法导出）——TS 契约
    // 真源是手写 bridge.ts + @open-it/types，specta 仅承担 invoke_handler 装配
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            // 旅程 A：二次启动转发文件路径到已有实例开新标签（ADR-004 单实例）
            let paths: Vec<String> = argv
                .iter()
                .skip(1)
                .filter(|a| std::path::Path::new(a).is_file())
                .cloned()
                .collect();
            if !paths.is_empty() {
                let _ = app.emit("openit/open-paths", paths);
            }
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .invoke_handler(builder.invoke_handler())
        .setup(move |app| {
            builder.mount_events(app);

            // 首启动 argv 的文件参数（冷启动双击关联文件）：存入 state，由前端
            // mount 后 invoke `startup_files_take` 主动拉取——emit 在 dev 冷启动
            // 早于前端 mount 会丢（2026-10-26 实测竞态），拉取模型无此问题；
            // 二次启动的单实例转发仍走事件（彼时前端必已监听）
            let startup_files: Vec<String> = std::env::args()
                .skip(1)
                .filter(|a| std::path::Path::new(a).is_file())
                .collect();
            let pending = if startup_files.is_empty() {
                None
            } else {
                Some(startup_files)
            };
            app.manage(commands::StartupFiles(std::sync::Mutex::new(pending)));
            // MRU 历史库 + 设置库：app 数据目录（不存在则建），初始化失败直接崩（契约失败不静默降级）
            let data_dir = app.path().app_data_dir().expect("获取数据目录失败");
            std::fs::create_dir_all(&data_dir).expect("创建数据目录失败");
            let history = openit_core::history::HistoryStore::open_at(&data_dir.join("history.db"))
                .expect("历史库初始化失败");
            let settings =
                openit_core::settings::SettingsStore::open_at(&data_dir.join("settings.db"))
                    .expect("设置库初始化失败");

            // 首帧主题（ADR-010）：三态走同一通路，media 查询只在 system 档做解析
            let mode = settings.theme_mode().expect("读取主题设置失败");
            let window_theme = match mode.as_str() {
                "light" => Some(tauri::Theme::Light),
                "dark" => Some(tauri::Theme::Dark),
                _ => None,
            };
            let init_script = format!(
                r#"(() => {{
  const mode = "{mode}";
  window.__OPEN_IT_THEME_MODE__ = mode;
  document.documentElement.dataset.mode = mode;
  document.documentElement.dataset.theme = mode === "system"
    ? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")
    : mode;
}})();"#
            );

            let webview =
                tauri::WebviewWindowBuilder::new(app, "main", tauri::WebviewUrl::default())
                    .title("Open It")
                    .inner_size(1280.0, 800.0)
                    .min_inner_size(720.0, 480.0)
                    .decorations(false)
                    .drag_and_drop(true)
                    .theme(window_theme)
                    .initialization_script(&init_script)
                    .build()
                    .expect("主窗口创建失败");

            // WebView2 浏览器加速键关闭（快捷键清单 §2①）：Ctrl+F 等先落我们自己的
            // 键位表，不弹 WebView 自带查找条。非 Windows 平台无此概念
            #[cfg(windows)]
            {
                use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Settings3;
                use windows_core::Interface;
                webview
                    .with_webview(|webview| unsafe {
                        // Settings() 挂在 ICoreWebView2 上；加速键开关在 Settings3 接口
                        if let Ok(core) = webview.controller().CoreWebView2() {
                            if let Ok(settings) = core.Settings() {
                                if let Ok(settings3) = settings.cast::<ICoreWebView2Settings3>() {
                                    let _ = settings3.SetAreBrowserAcceleratorKeysEnabled(false);
                                }
                            }
                        }
                    })
                    .expect("WebView2 设置失败");
            }
            app.manage(commands::AppState(
                Mutex::new(openit_core::session::SessionManager::new()),
                history,
                settings,
            ));
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Open It 运行失败");
}
