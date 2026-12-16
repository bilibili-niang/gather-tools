/**
 * 作品键别名读写（2026-12-09）
 *
 * 解决 t: 标题兜底键在重匹配到外部 ID 后失效的问题：
 * - 写路径：rebindWithMask 事务内记录 oldWorkKey → newWorkKey
 * - 读路径：旧 key 精确查不到时沿别名链跳到新 key
 */

import { QueryTypes, type Transaction } from 'sequelize'
import db from '@/config/db'

type KeyRow = { groupKey?: string; newKey?: string }

/** 在重绑事务内落别名；同 oldKey 多次重绑取最新目标 */
export async function recordWorkKeyAlias(
  oldKey: string | null | undefined,
  newKey: string | null | undefined,
  options?: { transaction?: Transaction }
): Promise<void> {
  if (!oldKey || !newKey || oldKey === newKey) return
  await db.query(
    `INSERT INTO share_work_key_alias (oldKey, newKey, createdAt)
     VALUES (:oldKey, :newKey, NOW())
     ON DUPLICATE KEY UPDATE newKey = VALUES(newKey)`,
    { replacements: { oldKey, newKey }, transaction: options?.transaction }
  )
}

/** 查一跳别名；不存在返回 null */
export async function resolveWorkKeyAlias(oldKey: string): Promise<string | null> {
  const rows = (await db.query(
    `SELECT newKey FROM share_work_key_alias WHERE oldKey = :oldKey LIMIT 1`,
    { replacements: { oldKey }, type: QueryTypes.SELECT }
  )) as unknown as KeyRow[]
  return rows?.[0]?.newKey ? String(rows[0].newKey) : null
}

/** 查条目当前 groupKey（事务内一致读） */
export async function findItemGroupKey(
  itemId: string,
  options?: { transaction?: Transaction }
): Promise<string | null> {
  const rows = (await db.query(
    `SELECT groupKey FROM share_item WHERE id = :itemId LIMIT 1`,
    { replacements: { itemId }, type: QueryTypes.SELECT, transaction: options?.transaction }
  )) as unknown as KeyRow[]
  return rows?.[0]?.groupKey ? String(rows[0].groupKey) : null
}

/** 查资源当前主绑定条目的 groupKey（evidence 为空的镜像边；与实际主身份同口径） */
export async function findPrimaryGroupKeyByShareId(
  shareId: string,
  options?: { transaction?: Transaction }
): Promise<string | null> {
  const rows = (await db.query(
    `SELECT i.groupKey
       FROM share_item_map m
       JOIN share_item i ON i.id = m.itemId
      WHERE m.shareId = :shareId AND m.evidence IS NULL
      LIMIT 1`,
    { replacements: { shareId }, type: QueryTypes.SELECT, transaction: options?.transaction }
  )) as unknown as KeyRow[]
  return rows?.[0]?.groupKey ? String(rows[0].groupKey) : null
}

/** LIKE 特殊字符转义（workKey 标题段可能含 % / _ / \） */
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&')
}
