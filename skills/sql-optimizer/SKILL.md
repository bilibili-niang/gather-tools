---
name: sql-optimizer
description: SQL 查询优化。慢查询分析、索引建议、N+1 检测、执行计划分析。支持 MySQL + Sequelize。
---

# SQL 优化器

## 何时使用

- 查询慢、接口响应慢
- 需要添加/调整索引
- 检测 N+1 查询问题
- 分析 SQL 执行计划

## 何时不使用

- 简单的 CRUD 操作

## 工作流程

### 1. 收集信息

```sql
-- 查看表行数
SELECT table_name, table_rows
FROM information_schema.tables
WHERE table_schema = 'birthdaydb_test';

-- 查看现有索引
SELECT index_name, column_name, non_unique
FROM information_schema.statistics
WHERE table_schema = 'birthdaydb_test' AND table_name = '目标表';
```

### 2. 分析执行计划

```sql
EXPLAIN FORMAT=JSON SELECT ...你的查询...;
```

关注红旗信号：
- **ALL** 全表扫描（缺少索引）
- **Using filesort** 排序无索引覆盖
- **Using temporary** 临时表（GROUP/DISTINCT 无索引）
- **rows** 列数值远大于返回行数（选择性差）

### 3. 常见反模式与修复

**反模式 1：SELECT \***

```sql
-- 之前（无法使用覆盖索引）
SELECT * FROM users WHERE status = 1;

-- 之后（只查需要的列）
SELECT id, userName, email FROM users WHERE status = 1;
```

**反模式 2：索引列上用函数**

```sql
-- 之前（无法使用 created_at 索引）
SELECT * FROM request_log WHERE YEAR(createdAt) = 2024;

-- 之后（走索引）
SELECT * FROM request_log
WHERE createdAt >= '2024-01-01' AND createdAt < '2025-01-01';
```

**反模式 3：N+1 查询**

```typescript
// 之前：1 + N 次查询
const roles = await Role.findAll();
for (const role of roles) {
  const permissions = await RolePermission.findAll({
    where: { roleId: role.id }
  });
}

// 之后：2 次查询
const roles = await Role.findAll({
  include: [{ model: RolePermission, as: 'permissions' }]
});
```

**反模式 4：深分页**

```sql
-- 之前（扫描并丢弃 10000 行）
SELECT * FROM records ORDER BY id LIMIT 20 OFFSET 10000;

-- 之后（游标分页）
SELECT * FROM records WHERE id > 上次最后的id ORDER BY id LIMIT 20;
```

### 4. 索引设计规则

1. WHERE / JOIN ON / ORDER BY 列加索引
2. 复合索引：等值条件在前，范围条件在后
3. 低基数列（如 boolean）不要单独建索引
4. 删除未使用或重复的索引

```sql
-- 复合索引示例：WHERE status = 1 AND createdAt > '2024-01-01' ORDER BY name
CREATE INDEX idx_roles_status_created
ON roles (status, createdAt, name);
```

### 5. 输出格式

```
原始查询：SELECT ...
问题：1. 全表扫描 2. 缺少索引

优化后：SELECT ...
索引建议：CREATE INDEX idx_xxx ON table (col1, col2);

预期效果：~30s → ~0.3s
```

## 项目内参考

- 数据库：MySQL 8.0，database = `birthdaydb_test`
- ORM：Sequelize 6 + sequelize-typescript
- Sequelize logging 默认关闭（`config/db.ts` → `logging: false`）
- 调试时临时开启：`logging: console.log`
