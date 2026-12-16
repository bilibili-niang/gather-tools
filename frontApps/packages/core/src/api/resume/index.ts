import request, { type RequestPagination } from '../request'

export const $resumeList = (params: RequestPagination) => {
  const { size, current } = params as any
  const page = current ?? 1
  const s = size ?? 20
  return request({ url: '/api/resume/list', method: 'get', params: { size: s, page } })
}

export const $resumeDetail = (id: string) => {
  return request({ url: `/api/resume/detail/${id}`, method: 'get' })
}

// 归属 userId 一律取 JWT, 请求体不再携带 (2026-11-12 越权修复); lang 见扩展⑨多语言
export const $resumeCreate = (data: { data: any; img?: string; title?: string; lang?: 'zh' | 'en' }) => {
  return request({ url: '/api/resume/create', method: 'post', data })
}

export const $resumeUpdate = (id: string, data: Partial<{ data: any; img: string; title: string }>) => {
  return request({ url: `/api/resume/update/${id}`, method: 'put', data })
}

export const $resumeDelete = (id: string) => {
  return request({ url: `/api/resume/delete/${id}`, method: 'delete' })
}

// 切换公开分享状态 (2026-11-12 扩展①公开分享; 归属一律取 JWT)
export const $resumeShareToggle = (id: string, isPublic: 0 | 1) => {
  return request({ url: `/api/resume/share-toggle/${id}`, method: 'patch', data: { isPublic } })
}

// 公开查看分享页 (免鉴权, 仅 isPublic=1 可见; noToken 不携带 JWT, ignoreLogin 不触发登录弹窗)
export const $resumeView = (id: string) => {
  return request({ url: `/api/resume/view/${id}`, method: 'get', noToken: true, ignoreLogin: true })
}

// 描述字段 AI 润色 (2026-11-12 扩展②; glm 通道, 无状态)
export const $resumeAiPolish = (text: string, fieldType?: string) => {
  return request({ url: '/api/resume-ai/polish', method: 'post', data: { text, fieldType } })
}

// 简历 AI 概要 (2026-11-19 改公开口径: 仅 isPublic=1 可生成, 与 $resumeView 同免鉴权;
// 分享页访客无 token, 原 jwtMust 会 401 弹登录框)
export const $resumeAiSummary = (id: string) => {
  return request({ url: `/api/resume-ai/summary/${id}`, method: 'post', noToken: true, ignoreLogin: true })
}

// 复制简历 (2026-11-12 扩展④列表管理; 服务端深拷贝)
export const $resumeCopy = (id: string) => {
  return request({ url: `/api/resume/copy/${id}`, method: 'post' })
}

// 重命名简历 (2026-11-12 扩展④列表管理)
export const $resumeRename = (id: string, title: string) => {
  return request({ url: `/api/resume/rename/${id}`, method: 'patch', data: { title } })
}

// ===== 投递追踪 (2026-11-12 扩展⑧) =====
export const $resumeDeliverList = (params?: { current?: number; size?: number; status?: number }) => {
  return request({ url: '/api/resume/deliver/list', method: 'get', params })
}

export const $resumeDeliverCreate = (data: { resumeId: string; company: string; position?: string }) => {
  return request({ url: '/api/resume/deliver/create', method: 'post', data })
}

export const $resumeDeliverUpdate = (id: string, data: { status?: number; company?: string; position?: string }) => {
  return request({ url: `/api/resume/deliver/update/${id}`, method: 'patch', data })
}

export const $resumeDeliverDelete = (id: string) => {
  return request({ url: `/api/resume/deliver/delete/${id}`, method: 'delete' })
}