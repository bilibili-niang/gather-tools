import { z } from 'koa-swagger-decorator'
import { commonResponse } from '@/controller/common'

// 创建简历的请求 (归属 userId 一律取 JWT, 请求体不再接收, 2026-11-12 越权修复)
const resumeCreateReq = z.object({
  data: z.object({}).passthrough(),
  img: z.string().optional(),
  title: z.string().optional(),
  lang: z.enum(['zh', 'en']).optional()
})

// 创建简历的响应
const resumeCreateRes = commonResponse({
  data: z.object({
    id: z.number(),
    userId: z.string(),
    data: z.object({}).passthrough(),
    img: z.string().optional(),
    title: z.string().optional(),
    createdAt: z.string(),
    updatedAt: z.string()
  })
})

// 获取简历列表的响应 (与 Service 实际返回 { records, total, current, size, pages } 对齐; id 实测为 UUID 字符串)
const resumeListRes = commonResponse({
  data: z.object({
    records: z.array(z.object({
      id: z.union([z.string(), z.number()]),
      userId: z.string(),
      data: z.object({}).passthrough(),
      img: z.string().optional(),
      title: z.string().optional(),
      createdAt: z.string(),
      updatedAt: z.string()
    })),
    total: z.number(),
    current: z.number(),
    size: z.number(),
    pages: z.number()
  })
})

// 简历ID参数类型
const resumeIdParam = z.string() // 路径参数是字符串

// 获取简历详情的响应
const resumeDetailRes = commonResponse({
  data: z.object({
    id: z.number(),
    userId: z.string(),
    data: z.object({}).passthrough(),
    img: z.string().optional(),
    title: z.string().optional(),
    createdAt: z.string(),
    updatedAt: z.string()
  })
})

// 更新简历的请求 (禁止携带 userId, Service 层白名单只收 data/img/title)
const resumeUpdateReq = z.object({
  data: z.object({}).passthrough().optional(),
  img: z.string().optional(),
  title: z.string().optional()
})

// 更新简历的响应
const resumeUpdateRes = commonResponse({
  data: z.object({
    id: z.number(),
    userId: z.string(),
    data: z.object({}).passthrough(),
    img: z.string().optional(),
    title: z.string().optional(),
    createdAt: z.string(),
    updatedAt: z.string()
  })
})

// 不需要额外的删除参数类型
// 直接通过路径参数获取ID

// 删除简历的响应
const resumeDeleteRes = commonResponse({
  data: z.null()
})

// ============================================================================
// 公开简历响应 (Phase 4 SSG 用)
// ============================================================================
// 说明 (2026-11-12 更新): resume 表已含 isPublic 字段 (schema/resume),
//   Repository 按 isPublic=1 过滤; 但请求体不含 isPublic 且 zod 会 strip 未知键,
//   当前无 API 可置 1, 需直连数据库或后续补公开开关接口。
//   未开启 RESUME_PUBLIC_V2_ENABLED 时接口一律 503。
//   详见 PUBLIC_API_README.md
// ============================================================================

// 公开列表的单条记录（仅含基础字段）
const resumePublicListItem = z.object({
  id: z.union([z.string(), z.number()]),
  title: z.string().nullable(),
  img: z.string().nullable().optional(),
  updatedAt: z.string().optional()
})

// 公开列表响应
const resumePublicListRes = commonResponse({
  data: z.object({
    records: z.array(resumePublicListItem),
    total: z.number().int()
  })
})

// 公开列表查询参数
const resumePublicListQuery = z.object({
  limit: z.coerce
    .number()
    .default(1000)
    .transform((val: number) => Math.min(5000, Math.max(1, val)))
})

// 公开详情响应（当前版本与基础 schema 字段保持一致，详细内容字段由前端决定）
const resumePublicDetailRes = commonResponse({
  data: z.object({}).passthrough()
})

// ============================================================================
// 扩展①公开分享（2026-11-12）
// ============================================================================

// 公开状态切换请求（body 白名单：仅 isPublic，归属一律取 JWT）
const resumeShareToggleReq = z.object({
  isPublic: z.union([z.literal(0), z.literal(1)])
})

// 公开状态切换响应
const resumeShareToggleRes = commonResponse({
  data: z.object({ isPublic: z.number() })
})

// 公开查看响应（/resume/view/:id，仅渲染所需字段 + 浏览量）
const resumeViewRes = commonResponse({
  data: z.object({
    id: z.union([z.string(), z.number()]),
    title: z.string().nullable(),
    data: z.object({}).passthrough(),
    viewCount: z.number(),
    updatedAt: z.string().optional()
  })
})

// 复制响应（2026-11-12 扩展④）
const resumeCopyRes = commonResponse({
  data: z.object({
    id: z.union([z.string(), z.number()]),
    title: z.string().optional()
  }).passthrough()
})

// 重命名请求（2026-11-12 扩展④）
const resumeRenameReq = z.object({
  title: z.string().trim().min(1).max(100)
})

export type ResumeCreateReq = z.infer<typeof resumeCreateReq>
export type ResumeCreateRes = z.infer<typeof resumeCreateRes>
export type ResumeListRes = z.infer<typeof resumeListRes>
export type ResumeDetailRes = z.infer<typeof resumeDetailRes>
export type ResumeUpdateReq = z.infer<typeof resumeUpdateReq>
export type ResumeUpdateRes = z.infer<typeof resumeUpdateRes>
export type ResumeDeleteRes = z.infer<typeof resumeDeleteRes>
export type IResumePublicListQuery = z.infer<typeof resumePublicListQuery>
export type ResumePublicListItem = z.infer<typeof resumePublicListItem>

export {
  resumeCreateReq,
  resumeCreateRes,
  resumeListRes,
  resumeIdParam,
  resumeDetailRes,
  resumeUpdateReq,
  resumeUpdateRes,
  resumeDeleteRes,
  resumePublicListRes,
  resumePublicListQuery,
  resumePublicDetailRes,
  resumeShareToggleReq,
  resumeShareToggleRes,
  resumeViewRes,
  resumeCopyRes,
  resumeRenameReq
}