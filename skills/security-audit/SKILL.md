---
name: security-audit
description: 安全审计。代码漏洞扫描、敏感信息检测、依赖 CVE 检查、OWASP Top 10 审查与公开产物脱敏复核。覆盖前后端。
---

# 安全审计

## 何时使用

- 代码安全审查
- 检查是否有硬编码密钥/密码
- 依赖包漏洞扫描
- 上线前安全检查

## 何时不使用

- 日常开发（非安全相关）

## 审计范围

### 1. 依赖漏洞扫描

```bash
# 后端
cd backend && pnpm adminBackend:lint

# 检查已知 CVE
npm audit --json 2>/dev/null
```

### 2. 敏感信息检测

检查以下文件是否被提交到 git：

```bash
# .env 文件（已在 .gitignore 中，但需确认）
git ls-files | grep -i '\.env'

# 硬编码密码/密钥
grep -rn "password.*=.*['\"]" --include="*.ts" --include="*.js" src/
grep -rn "secret.*=.*['\"]" --include="*.ts" --include="*.js" src/
```

**本项目已知硬编码**（测试环境，生产需改）：
- `backend/apps/crossPlatformBackend/.env.development` → 本地开发数据库口令，真实值不写入公开文档
- `AGENTS.md` → 本地测试账号口令示例，应统一改为占位符

审计报告只记录风险类型、文件位置和修复方向，不贴出密码、secret、token、连接串或其他敏感值。

### 3. OWASP Top 10 审查

**A01 权限控制**：
- API 路由是否都有 JWT 认证中间件
- 是否有未授权的管理接口暴露
- CORS 配置是否过于宽松

**A03 注入**：
- SQL 查询是否使用参数化（Sequelize ORM 默认安全）
- 是否有 `sequelize.query()` 拼接用户输入
- 前端是否有 `v-html` 使用不可信数据

**A05 安全配置**：
- 生产环境是否关闭了 debug 日志
- 错误响应是否暴露了 stack trace
- 是否有默认密码未修改

**A07 XSS**：
- 前端是否有 `innerHTML` 赋值
- 用户输入是否做了转义

### 4. 认证安全

- JWT secret 是否使用强随机值
- Token 过期时间是否合理
- 密码是否使用 md5（本项目使用 md5，建议升级到 bcrypt）
- 是否有暴力破解防护（rateLimit 中间件已配置）

### 5. 输出格式

公开审计报告不得泄露凭据、账号、token、服务器情报、个人信息或完整敏感日志；敏感值用占位符替代。

```
安全审计报告
============
项目: front-and-behind
扫描文件: 142
发现: 5 (1 Critical, 2 High, 2 Medium)

[Critical] 硬编码数据库密码
  文件: backend/apps/crossPlatformBackend/.env.development:11
  修复: 生产环境使用环境变量，.env.development 仅限本地开发

[High] 密码使用 MD5 哈希
  文件: backend/apps/crossPlatformBackend/src/utils/initialize/index.ts:71
  修复: 升级为 bcrypt，添加 salt rounds
```

## 项目内参考

- `.gitignore` 已排除 `.env*`（`!.env.example` 除外）
- `superutils.db` 数据库文件已排除
- JWT 中间件：`backend/apps/crossPlatformBackend/src/middleware/jwtMiddleware/`
- 限流中间件：`backend/apps/crossPlatformBackend/src/middleware/rateLimit/`
- CORS 配置：`backend/apps/crossPlatformBackend/src/app/index.ts` 第 92-106 行
