/**
 * 作品身份（workId）集中管理（2026-12-10）
 *
 * 背景：作品身份从派生的 groupKey（t: 标题 / e: 外部 ID）迁移到不可变的 share_work.id。
 * 详见 .docs/12-10/作品身份不可变架构设计.md。
 *
 * 核心不变量：一个作品 = 一个 share_work 行；groupKey 变化（t:→e:，重匹配/AI 识别）时，
 * 条目换 groupKey 但继承同一 workId，share_work.canonicalKey 更新到新键。这样 URL 恒定。
 *
 * 本模块放 shared 供 ItemService（写）与 MetaMatchService（重绑）共用，避免跨层反向 import。
 */
import { Op, type Transaction } from 'sequelize'
import ShareItem from '@/schema/share/ShareItem'
import ShareWork from '@/schema/share/ShareWork'
import ShareItemMap from '@/schema/share/ShareItemMap'
import type { ItemKind } from '@/schema/share/ShareItem'

/** 按 workKey 查或建作品，返回 workId。同 workKey 必得同一 workId。 */
export async function ensureWork(
  workKey: string,
  meta: { kind?: string; title?: string },
  options?: { transaction?: Transaction }
): Promise<string> {
  const existing = await ShareWork.findOne({
    where: { canonicalKey: workKey },
    attributes: ['id'],
    transaction: options?.transaction
  })
  if (existing) return existing.id
  const created = await ShareWork.create(
    {
      id: require('node:crypto').randomUUID().replace(/-/g, ''),
      kind: (meta.kind || 'other') as ItemKind,
      title: String(meta.title || ''),
      canonicalKey: workKey,
      status: 0
    } as any,
    { transaction: options?.transaction }
  )
  return created.id
}

/** 把作品 canonicalKey 更新到新 workKey（身份不变，只是当前键变化） */
export async function retargetWork(
  workId: string,
  newWorkKey: string,
  meta: { kind?: string; title?: string },
  options?: { transaction?: Transaction }
): Promise<void> {
  const patch: Record<string, unknown> = { canonicalKey: newWorkKey }
  if (meta.title) patch.title = String(meta.title)
  if (meta.kind) patch.kind = meta.kind
  await ShareWork.update(patch, { where: { id: workId }, transaction: options?.transaction })
}

/**
 * 从资源的主绑定边（evidence IS NULL）找到当前条目归属的 workId。
 * 重绑前取它作为继承源——比标题猜测可靠（TMDB 正式名可能与资源原标题不同）。
 */
export async function findPrimaryWorkIdByShareId(
  shareId: string,
  options?: { transaction?: Transaction }
): Promise<string | null> {
  const edge = await ShareItemMap.findOne({
    where: { shareId, evidence: null },
    attributes: ['itemId'],
    transaction: options?.transaction
  })
  if (!edge) return null
  const item = await ShareItem.findOne({
    where: { id: edge.itemId },
    attributes: ['workId'],
    transaction: options?.transaction
  })
  return item?.workId ? String(item.workId) : null
}

/**
 * e: 键条目新建时，探测同标题 t: 别名条目的 workId 作为继承源（AI 识别等标题相近场景）。
 * 重绑场景走 findPrimaryWorkIdByShareId（更可靠），此处仅作补充。找不到返回 null。
 */
export async function findAliasWorkId(
  aliasGroupKey: string,
  options?: { transaction?: Transaction }
): Promise<string | null> {
  if (!aliasGroupKey.startsWith('t:')) return null
  const row = await ShareItem.findOne({
    where: { groupKey: aliasGroupKey },
    attributes: ['workId'],
    transaction: options?.transaction
  })
  return row?.workId ? String(row.workId) : null
}

/** 清理无条目的孤儿 work（workId 被继承后，原新建的 work 可能不再被引用） */
export async function dropOrphanWork(
  workId: string,
  options?: { transaction?: Transaction }
): Promise<void> {
  const count = await ShareItem.count({ where: { workId }, transaction: options?.transaction })
  if (count === 0) {
    await ShareWork.destroy({ where: { id: workId }, transaction: options?.transaction })
  }
}
