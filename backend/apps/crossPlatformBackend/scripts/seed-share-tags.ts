import ShareTagType from '@/schema/share/ShareTagType'
import ShareTag from '@/schema/share/ShareTag'
import { info, error } from '@/config/log4j'
import seq from '@/config/db'

/**
 * 标签系统基础数据（幂等 findOrCreate）
 *
 * 内置类型"资源分类" + 初始词表（isBuiltin=true，后端删除接口拒绝内置项）：
 * 网盘资源（爬取资源默认类型，入库自动打标且 setShareTags 强制保留）/
 * 影片 / 剧集 / 动漫（tmdb 规则自动打标）/ 电子书（fileTree 扩展名规则）
 *
 * 历史：2026-09-11 曾短暂退役「网盘资源」（见 .temp/cleanup-pan-resource-tag/），
 * 同日推翻恢复为爬取资源默认类型，回填脚本见 .temp/backfill-pan-tag/
 */
const BUILTIN_TYPE = { name: '资源分类', sort: 0 }

const BUILTIN_TAGS: Array<{ name: string; sort: number }> = [
  { name: '网盘资源', sort: 0 },
  { name: '影片', sort: 1 },
  { name: '剧集', sort: 2 },
  { name: '动漫', sort: 3 },
  { name: '电子书', sort: 4 },
]

export async function seedShareTags() {
  const transaction = await seq.transaction()
  try {
    const [type] = await ShareTagType.findOrCreate({
      where: { name: BUILTIN_TYPE.name },
      defaults: { ...BUILTIN_TYPE, isBuiltin: true } as any,
      transaction,
    })

    for (const tag of BUILTIN_TAGS) {
      await ShareTag.findOrCreate({
        where: { name: tag.name },
        defaults: { ...tag, typeId: type.id, isBuiltin: true } as any,
        transaction,
      })
    }

    await transaction.commit()
    info(`标签基础数据就绪（类型 1 个，内置标签 ${BUILTIN_TAGS.length} 个）`)
  } catch (err) {
    await transaction.rollback()
    error('标签基础数据初始化失败:', err)
    throw err
  }
}
