# crossPlatformBackend

基于 Koa + TypeScript + Sequelize + Swagger 的后端服务。

## 项目信息

| 项 | 值 |
|---|---|
| 项目名称 | crossPlatformBackend |
| 包名 | @pkg/koa-api |
| 运行端口 | 30033 |
| 运行环境 | production |
| 数据库 | MySQL（`.env` 中 `DATABASE_NAME`，当前为 admin_project） |

## 快速启动

### 方式一：PM2 管理（推荐，生产环境）

```bash
# 进入项目目录
cd /www/wwwroot/frontAndBehind/backend/apps/crossPlatformBackend

# 启动服务
pm2 start ecosystem.config.cjs

# 查看状态
pm2 status

# 查看日志
pm2 logs crossPlatformBackend

# 重启服务
pm2 restart crossPlatformBackend

# 停止服务
pm2 stop crossPlatformBackend
```

### 方式二：直接运行（开发/调试）

```bash
# 进入项目目录
cd /www/wwwroot/frontAndBehind/backend/apps/crossPlatformBackend

# 构建
pnpm build

# 启动
pnpm adminBackend:start
# 或
node dist/src/main.js
```

### 方式三：Nodemon 监听

```bash
cd /www/wwwroot/frontAndBehind/backend/apps/crossPlatformBackend

# 开发环境（加载 .env.development）
pnpm adminBackend:dev

# 生产环境（加载 .env.production）
pnpm adminBackend:prod
```

## 项目结构

```
crossPlatformBackend/
├── src/                    # 源码目录
│   ├── main.ts            # 入口文件
│   ├── app/               # Koa 应用配置
│   ├── controller/        # 控制器
│   ├── service/           # 业务逻辑
│   ├── repository/        # 数据访问
│   ├── schema/            # 数据模型
│   ├── router/            # 路由
│   ├── middleware/        # 中间件
│   ├── config/            # 配置文件
│   └── utils/             # 工具函数
├── dist/                   # 构建产物
│   └── src/main.js        # 入口文件（构建后）
├── .env                    # 环境变量配置
├── ecosystem.config.cjs    # PM2 配置文件
├── package.json
└── tsconfig.json
```

## 接口文档

服务启动后，访问 Swagger 文档：

```
http://localhost:30033/swagger-html
```

## 自动部署（GitHub Actions）

仓库配置了 `.github/workflows/backend-deploy.yml`，push `main` 分支后自动执行：

1. scp `backend/` 到服务器 `/opt/projects/frontAndBehind/backend`
2. 服务器执行 `pnpm install --frozen-lockfile=false`
3. `docker restart admin-prod` 重启服务容器（Node 进程启动时加载代码，不重启容器则部署不生效）

## 常用命令

```bash
# 安装依赖
pnpm install

# 构建
pnpm build

# 代码检查
pnpm adminBackend:lint

# 类型检查
pnpm adminBackend:typecheck
```

### 数据库迁移（2026-12-06 起）

表结构变更一律走 `src/migrations/` 手写迁移，由执行器统一管理；`sequelize.sync()` 只负责建缺失新表与新索引。

```bash
pnpm adminBackend:migrate                  # pre 迁移 → sync → post 迁移（默认本地 .env）
pnpm adminBackend:migrate:status           # 查看执行记录（schema_migrations 表）
pnpm adminBackend:migrate -- --dry-run     # 只打印计划，不写库
pnpm adminBackend:migrate -- --down 2026-12-06-001-schema-alignment  # 回滚单个受管迁移
```

- 新增迁移：在 `src/migrations/` 建 `<日期>-<序号>-<语义>.ts` 导出 `{ up, down? }`，并在 `src/migrations/manifest.ts` 按文件名顺序登记；漏登记会被单测拦截。
- 阶段选择：补列/改列/数据映射用 `pre`（sync 前，否则索引引用缺列会中断启动）；生成列、FULLTEXT 等 sync 不管的结构用 `post`。
- 已执行迁移禁止修改内容（checksum 校验会 fail-fast）；确需调整请新增迁移，或用 `--refresh-checksum` 显式接受无害改动。
- 生产库执行需显式加 `--allow-prod`；服务启动时由 `initDatabase()` 自动执行 pre/post 两阶段。
- 详细决策与验证见 `.docs/12-06/本地库Schema迁移专项方案.md`。

## 注意事项

1. **构建产物路径**：入口文件在 `dist/src/main.js`，不是 `dist/main.js`
2. **端口配置**：在 `.env` 文件中修改 `PORT` 变量
3. **数据库配置**：在 `.env` 文件中修改数据库连接信息
4. **PM2 配置**：`ecosystem.config.cjs` 为服务器侧历史部署生成物，仓库中不维护；当前自动部署链路见上方「自动部署（GitHub Actions）」

## 故障排查

### 服务启动失败
```bash
# 查看 PM2 日志
pm2 logs crossPlatformBackend --lines 100

# 检查 .env 文件是否存在
ls -la .env

# 检查构建产物
ls -la dist/src/main.js
```

### 数据库连接失败
```bash
# 检查 MySQL 服务状态
systemctl status mysql

# 检查 .env 中的数据库配置
cat .env | grep DATABASE
```
