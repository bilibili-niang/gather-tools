---
name: api-tester
description: API 接口测试。REST 端点测试、响应验证、认证流程调试、接口契约检查。支持 Koa 后端。
---

# API 测试器

## 何时使用

- 测试新开发的 API 端点
- 调试接口返回异常
- 验证认证/授权流程
- 检查接口响应格式是否符合契约

## 何时不使用

- 前端页面测试

## 工作流程

### 1. 收集端点信息

- URL、Method（GET/POST/PUT/DELETE）
- Headers（Content-Type、Authorization、Blade-Auth）
- Body（JSON / FormData）
- 预期状态码和响应结构
- 公开文档中只保留字段名、类型和占位符，不贴真实账号、口令、token、内部地址或响应中的个人信息

### 2. 发送请求

```bash
# GET 请求
curl -s -w "\nHTTP Status: %{http_code}\nTime: %{time_total}s\n" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Blade-Auth: $BLADE_TOKEN" \
  "http://localhost:30033/api/user/list"

# POST 请求
curl -s -w "\nHTTP Status: %{http_code}\nTime: %{time_total}s\n" \
  -X POST \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $TOKEN" \
  -d '{"userName":"<本地测试账号>","password":"<本地测试密码>"}' \
  "http://localhost:30033/api/user/login"
```

### 3. 验证响应

检查顺序：
1. 状态码是否符合预期
2. 响应时间是否可接受（>2s 标记为慢）
3. Content-Type 是否正确
4. 响应体结构是否符合契约
5. 关键字段值是否正确

### 4. 响应契约检查

本项目统一响应格式：

```json
{
  "code": 200,
  "success": true,
  "msg": "操作成功",
  "data": { ... }
}
```

列表接口 `data` 必须包含：

```json
{
  "records": [],
  "total": 0,
  "current": 1,
  "size": 10
}
```

### 5. 输出格式

```
API 测试结果
============
端点: POST /api/user/login
状态: 200 OK (预期 200) — PASS
耗时: 89ms
Body: 合法 JSON，含 token

断言:
  [PASS] body.success == true
  [PASS] body.data.token 存在
  [PASS] body.data.token 是字符串

结果: 3/3 通过
```

## 项目内参考

- Admin 后端：`http://localhost:30033`（`.env` 默认；`.env.development` = 3279）
- Swagger 文档：`http://localhost:30033/swagger-html`
- 双 Token 机制：`Authorization`（Basic + JWT）+ `Blade-Auth`（纯 JWT）
- 测试账号：`<本地测试账号>` / `<本地测试密码>`；真实口令不写入公开文档
