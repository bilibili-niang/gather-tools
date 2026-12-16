// HTTP 状态码速查数据（E 类内容页）
import type { MemoSection } from '../components/ContentMemoShell/index'

export const HTTP_STATUS_MEMO: MemoSection[] = [
  {
    id: '2xx',
    title: '2xx 成功',
    items: [
      { term: '200 OK', desc: '请求成功（GET/PUT 通用）' },
      { term: '201 Created', desc: '创建成功（POST 新资源）' },
      { term: '202 Accepted', desc: '已受理，异步处理中' },
      { term: '204 No Content', desc: '成功无返回体（DELETE 常用）' },
      { term: '206 Partial Content', desc: '范围请求（断点续传/分片）' }
    ]
  },
  {
    id: '3xx',
    title: '3xx 重定向',
    items: [
      { term: '301 Moved Permanently', desc: '永久重定向（SEO 权重转移）' },
      { term: '302 Found', desc: '临时重定向' },
      { term: '304 Not Modified', desc: '缓存命中，协商缓存核心' },
      { term: '307 Temporary Redirect', desc: '临时重定向且保持方法（302 的严格版）' },
      { term: '308 Permanent Redirect', desc: '永久且保持方法' }
    ]
  },
  {
    id: '4xx',
    title: '4xx 客户端错误',
    items: [
      { term: '400 Bad Request', desc: '请求参数/语法错误' },
      { term: '401 Unauthorized', desc: '未认证（缺/错凭证）' },
      { term: '403 Forbidden', desc: '已认证但无权限' },
      { term: '404 Not Found', desc: '资源不存在' },
      { term: '405 Method Not Allowed', desc: '方法不支持（POST 打 GET 接口）' },
      { term: '409 Conflict', desc: '状态冲突（重复创建/版本冲突）' },
      { term: '413 Payload Too Large', desc: '请求体过大' },
      { term: '415 Unsupported Media Type', desc: 'Content-Type 不支持' },
      { term: '422 Unprocessable Entity', desc: '格式对但语义校验失败' },
      { term: '429 Too Many Requests', desc: '限流（配合 Retry-After）' }
    ]
  },
  {
    id: '5xx',
    title: '5xx 服务端错误',
    items: [
      { term: '500 Internal Server Error', desc: '服务端内部错误（看日志）' },
      { term: '501 Not Implemented', desc: '不支持该功能' },
      { term: '502 Bad Gateway', desc: '网关收到无效响应（后端挂了）' },
      { term: '503 Service Unavailable', desc: '暂不可用（过载/维护）' },
      { term: '504 Gateway Timeout', desc: '网关超时（后端太慢）' }
    ]
  }
]
