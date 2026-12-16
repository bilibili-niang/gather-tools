//! 大文件性能基准（M1/M3 验收指标：设计文档《OpenIt虚拟文本视图设计》§7）
//!
//! 默认不跑（1GB 夹具生成 + 全文扫描耗时明显），release 模式显式执行：
//!
//! ```bash
//! cd src-tauri/crates/openit-core && cargo test --release --test bench_large -- --ignored --nocapture
//! ```
//!
//! 验收线（非功能需求）：任意文件首屏 < 200ms / GB 级全文搜索 < 2s / 滚动 60fps
//! （滚动=单次 read_lines 60 行，以 <5ms 为代理指标）

use openit_core::search::SearchCursor;
use openit_core::session::{Session, SessionManager, INDEX_CHUNK_BYTES};
use std::io::{BufWriter, Write};
use std::path::PathBuf;
use std::time::Instant;

const TARGET_BYTES: u64 = 1024 * 1024 * 1024; // 1 GB
const LINE_PATTERN: &str = "2026-10-24 12:00:00 INFO worker=api request_id=req-000123 path=/api/v1/items status=200 latency_ms=42 bytes=1024\n";

fn fixture_path() -> PathBuf {
    std::env::temp_dir().join("openit-bench-1gb.log")
}

/// 幂等生成 1GB 日志夹具（每 ~64 行埋一个 ERROR 关键词）
fn ensure_fixture() -> PathBuf {
    let path = fixture_path();
    if path.exists()
        && path
            .metadata()
            .map(|m| m.len() == TARGET_BYTES)
            .unwrap_or(false)
    {
        return path;
    }
    let f = std::fs::File::create(&path).expect("创建夹具失败");
    let mut w = BufWriter::with_capacity(1 << 20, f);
    let mut written: u64 = 0;
    let mut i: u64 = 0;
    while written < TARGET_BYTES {
        let line = if i % 64 == 0 {
            "2026-10-24 12:00:00 ERROR worker=api request_id=req-000123 path=/api/v1/items status=500 latency_ms=999 error=timeout\n"
        } else {
            LINE_PATTERN
        };
        w.write_all(line.as_bytes()).expect("写夹具失败");
        written += line.len() as u64;
        i += 1;
    }
    w.flush().unwrap();
    path
}

#[test]
#[ignore = "1GB 基准：cargo test --release --test bench_large -- --ignored --nocapture"]
fn bench_1gb_open_read_index_search() {
    let path = ensure_fixture();
    println!("夹具: {}", path.display());

    // 1) 打开 + 首屏（验收 < 200ms）
    let t0 = Instant::now();
    let mut mgr = SessionManager::new();
    let opened = mgr.open(&path, None).expect("打开失败");
    let open_elapsed = t0.elapsed();
    println!(
        "open(含首屏 256KB 解码): {:?}  first_lines={}  encoding={}",
        open_elapsed,
        opened.first_lines.len(),
        opened.encoding
    );
    assert!(open_elapsed.as_millis() < 200, "首屏超时: {open_elapsed:?}");

    let arc = mgr.get(opened.session_id).unwrap();
    let mut sess = arc.lock().unwrap();

    // 2) 索引全量吞吐（先于滚动基准：read_lines 的 <5ms 验收前提是索引就绪；
    //    未就绪时的大跳转会同步推进索引——冷跳转成本 = 全量索引扫描，见下方打印）
    let t2 = Instant::now();
    loop {
        let p = sess.advance_index(INDEX_CHUNK_BYTES);
        if p.done {
            break;
        }
    }
    let index_elapsed = t2.elapsed();
    let gb = TARGET_BYTES as f64 / 1024.0 / 1024.0 / 1024.0;
    println!(
        "行索引全量: {:?}  行数 {}  吞吐 {:.2} GB/s",
        index_elapsed,
        sess.line_count(),
        gb / index_elapsed.as_secs_f64()
    );
    assert!(sess.index.is_done());

    // 3) 中段 read_lines 60 行（滚动 60fps 代理，验收 < 5ms）
    let mid = 8_000_000;
    let t1 = Instant::now();
    let lines = sess.read_lines(mid, 60);
    let read_elapsed = t1.elapsed();
    println!(
        "read_lines(8M 行处, 60 行): {:?}  实际 {} 行",
        read_elapsed,
        lines.len()
    );
    assert_eq!(lines.len(), 60);
    assert!(
        read_elapsed.as_millis() < 5,
        "read_lines 超时: {read_elapsed:?}"
    );

    // 3b) 冷跳转语义实测（索引未就绪时 read_lines 同步推进索引）：清空索引后跳 8M 行
    //     该成本 = 剩余未索引部分的扫描时间，前端以「≥ N 行（统计中…）」渐进呈现覆盖
    {
        let saved = std::mem::replace(&mut sess.index, openit_core::lines::LineIndex::new());
        let t5 = Instant::now();
        let cold = sess.read_lines(mid, 60);
        let cold_elapsed = t5.elapsed();
        sess.index = saved;
        println!(
            "冷跳转(索引从零推到 8M 行): {:?}  实际 {} 行",
            cold_elapsed,
            cold.len()
        );
    }

    // 4) 全文搜索（验收 < 2s）：aho-corasick 流式 16MB/轮
    let t3 = Instant::now();
    let mut cursor = SearchCursor::new();
    let mut total = 0usize;
    loop {
        let r = sess.search("ERROR", &mut cursor, 16 * 1024 * 1024, 10_000);
        total += r.hits.len();
        if r.done {
            break;
        }
    }
    let search_elapsed = t3.elapsed();
    println!(
        "全文搜索 \"ERROR\": {:?}  命中 {}  吞吐 {:.2} GB/s",
        search_elapsed,
        total,
        gb / search_elapsed.as_secs_f64()
    );
    assert!(
        search_elapsed.as_secs_f64() < 2.0,
        "搜索超时: {search_elapsed:?}"
    );
    // 1GB / ~64 行一错 → 约 2.8 万命中（数量级断言）
    assert!(total > 20_000, "命中数异常: {total}");

    // 5) 搜索命中行号一致性抽查（索引完成后 line 应全可得）
    let mut cursor = SearchCursor::new();
    let first_round = sess.search("ERROR", &mut cursor, 16 * 1024 * 1024, 100);
    assert!(first_round.hits.iter().all(|h| h.line.is_some()));

    let _ = Session::open; // 引用防 unused
}
