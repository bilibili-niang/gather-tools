# 临时脚本规范

## 规则

所有临时脚本（数据库检查、数据修复、调试脚本等）必须放在 `.temp/` 目录下。

## 目录结构

```
.temp/
├── README.md           # 本说明文件
├── check-db.ts         # 数据库检查
├── fix-indexes.ts      # 索引修复
├── reset-task.ts       # 任务状态重置
└── ...                 # 其他临时脚本
```

## 命名规范

- 使用 kebab-case 命名（如 `fix-indexes.ts`）
- 名称应清晰表达脚本用途
- 按功能分类：`check-*`（检查）、`fix-*`（修复）、`reset-*`（重置）

## 运行方式

```bash
# 在 backend/apps/crossPlatformBackend 目录下运行（注意是三级相对路径）
cd backend/apps/crossPlatformBackend
npx tsx ../../../.temp/xxx.ts
```

## 禁止事项

- ❌ 禁止在项目根目录创建临时脚本
- ❌ 禁止在 `src/` 目录下创建临时脚本
- ❌ 禁止在 `backend/` 或 `frontApps/` 根目录创建临时脚本

## 清理

临时脚本会提交到 git，作为项目历史的一部分。如果脚本不再需要，可以在 `.temp/README.md` 中标注已废弃。
