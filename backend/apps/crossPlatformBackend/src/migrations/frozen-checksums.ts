/**
 * 迁移发布指纹基线（2026-12-10 建立）
 *
 * 背景：checksum 防篡改只校验「库内记录 vs 当前文件」，但无法阻止「已发布迁移文件被原地改动」。
 * 一次真实事故：草稿版迁移连共享 dev 库执行并写下 checksum，之后文件被改成最终版才提交，
 * 导致所有拉取最新代码的开发环境启动即 fail-fast。根因是「发布后冻结」契约没有机器约束。
 *
 * 本文件把全部已登记迁移的源码 sha256 固化为「发布指纹」：
 *   - frozen-baseline.test.ts 校验磁盘文件的发布指纹 === 基线 → 改已发布迁移即红灯
 *   - 新增迁移必须同步在此登记（测试会拦截漏登记/幽灵条目）
 *   - 已发布迁移若要变更结构，只能新增一个新迁移文件，禁止原地修改
 *   - runner 失配诊断用「发布指纹是否命中基线」区分草稿补档 vs 高风险改动
 *
 * 口径（2026-12-10 统一，曾因双口径导致生产 502）：
 *   - frozenChecksum = 先把 CRLF 归一为 LF，再 sha256 → 跨平台稳定。
 *   - runner.checksumFor 已改为直接取本基线的发布指纹；数据库 checksum 与发布指纹现在是同一个值。
 *   历史教训：旧版 checksumFor 用「文件原始字节」，Windows 开发机连生产库执行迁移时
 *   写入 CRLF 口径记录，Linux 生产 checkout 出 LF 文件算出不同值 → 启动即 fail-fast、API 全挂。
 *   绝不要再退回「原始字节」口径。
 *
 * 生成命令（仓库根，规范化 LF 口径，跨平台一致）：
 *   for f in $(git ls-tree --name-only HEAD backend/apps/crossPlatformBackend/src/migrations/ \
 *     | grep -E '\.ts$' | grep -vE '/(manifest|runner|types|cli|frozen-checksums)\.ts$'); do
 *     base=$(basename "$f"); h=$(git show "HEAD:$f" | sed 's/\r$//' | sha256sum | cut -d' ' -f1);
 *     printf "  '%s': '%s',\n" "$base" "$h";
 *   done
 */

import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import path from 'node:path'

export const FROZEN_CHECKSUMS: Readonly<Record<string, string>> = {
  '2026-07-17-001-share.ts': '162d842a01642a0d668216483febc5cc09a8a2ec5cebdade22d16a22607256f1',
  '2026-08-21-001-resume-isPublic.ts': 'bea313a670fdcae7a1b40f53030afd1a51f03e2b6e2c2f1c58de55bb3721d51a',
  '2026-08-25-001-share-source-type.ts': '9109b984ccfc574d416efa819de9e514954683c3531326c5b1dffe38ce6b96ad',
  '2026-08-27-001-share-link-status.ts': 'c5e06c7e1921c5403e9db1f5dc1a993635fb59ea36e27d625c0fa551ddad0210',
  '2026-08-27-002-share-drop-publish-columns.ts': '8031e7262362ade500c4f16d7579911730ac00ce3b651b93a8440d34ff9a82e6',
  '2026-08-29-001-pan-crawl-task-config.ts': '75f1336e204cc286823471752191bd03e262d61b68f0b3cdbf60038060f9fe63',
  '2026-09-03-001-share-file-tree.ts': 'ccf549f72d271bf79bcf92e993d7c179543a321ac153788bd5b7c1f19900d4d0',
  '2026-09-03-002-share-tmdb-meta.ts': '89e0d0531ad3e4d8c10912aa3b7204d0a6d1a92124026269487cce2a1b985261',
  '2026-09-07-001-share-manual-match.ts': 'e8eda0ed3c70e04f93813a52cd472094898c8ae2c1af1474457e7aebe2da9add',
  '2026-09-20-001-share-film-content-type.ts': '7483f1435ba7b041d0d652dc07aeb6a572a736f670d44e173236f18b87d7c33a',
  '2026-10-08-001-share-has-tree.ts': '42c7abaa5bed805a0463b3944eb88b49109ed8c35a02ea83ba6549c855e820c3',
  '2026-10-15-001-share-film-item-origin-countries.ts': '60655997c49252458fcd911b740d7027b581c985f7e7159194a8644246b3c31b',
  '2026-10-16-001-blog-juejin-columns.ts': 'aea6855257ad269f045f3e46bc94e58f49165871633ed5d26090e6809935da9e',
  '2026-11-11-001-market-event-followups.ts': '10af77113f2d01d7b0365d5b0909e809c633d34efb8c37c74236a5e6cf59ffc6',
  '2026-11-12-001-resume-img-text.ts': '67f00a9b3a7cfa53aae8d65214f9a765f032b849ad7017f978c1eed37b3c925e',
  '2026-11-12-002-resume-viewcount.ts': '421d5966e732441727d68adb0c79297485848fa287584d2c8090f9547d64d46a',
  '2026-11-12-003-resume-lang.ts': '235075b97696d6fbcc09a0e4bc0da8bf8f0a0bd0b1dc4165d76645b889041395',
  '2026-11-13-001-market-prompt-version.ts': '3f4cfcd9868e0becddac0200a17b9addfb69b9f6c72da000618150eef5d71da5',
  '2026-11-13-002-seo-push-log-engine-baidu.ts': 'dc6b6155798136d92d8cf933bbd66b395791ccb5d2a3c48f6718a1d9a98c1709',
  '2026-11-13-003-market-event-impact-direction.ts': '48e1558603116931502cfa28590b41965e299afc6492efaf92bc0f781ea632ad',
  '2026-11-19-001-user-drop-dual-track.ts': 'a9b2557ee37032f8cdc5ee71f039a77a66d4c91e27dea2a8bbb6b2208cd8a0df',
  '2026-12-03-001-share-search-fulltext.ts': 'a4a55255e67243739c8765a431310211a9eae8667adc2c27d04214736c0a9c57',
  '2026-12-06-001-schema-alignment.ts': '58f988caf3a096a0bd5251b380930fbe9a43e312f54fa01d9adf73244da9a29c',
  '2026-12-09-001-share-work-key-alias.ts': '15caaf466fdcfcbd79d63435129db9f97988602390b73dcc1a317e19b9c96de0',
  '2026-12-10-001-share-work.ts': 'fbd9ad0b9e6f4bfdd266af731aaf6085fe6312890d68b4d9192b6436cce8b828',
  '2026-12-15-001-share-linkstatus-index.ts': '9fd421e631c93851147226bc1a19cfd17499c66f15d12d76ae8674549f1be99d'
}

/** 不参与迁移身份的基础设施文件（冻结基线只覆盖迁移本体） */
export const MIGRATION_INFRA_FILES = new Set([
  'manifest.ts',
  'runner.ts',
  'types.ts',
  'cli.ts',
  'frozen-checksums.ts'
])

/** 归一化换行（CRLF/CR → LF）后计算 sha256 —— 跨平台稳定的发布指纹 */
export function frozenChecksum(source: Buffer | string): string {
  const text = (typeof source === 'string' ? source : source.toString('utf8')).replace(/\r\n?/g, '\n')
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

/** 读取迁移文件并算发布指纹；文件不存在返回 null */
export function frozenChecksumOf(file: string, migrationsDir: string): string | null {
  try {
    return frozenChecksum(readFileSync(path.join(migrationsDir, file)))
  } catch {
    return null
  }
}
