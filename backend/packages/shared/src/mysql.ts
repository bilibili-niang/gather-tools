/**
 * MySQL 工具函数
 *
 * 注意：这些函数仅用于数据库初始化阶段（确保数据库存在）。
 * 业务数据访问应统一使用 sequelize-typescript ORM，禁止在 Service/Repository 层使用这些函数。
 */

import mysql from 'mysql2/promise'

export interface MySqlPoolConfig {
  host: string
  port: number
  user: string
  password: string
  database?: string
  waitForConnections?: boolean
  connectionLimit?: number
  queueLimit?: number
}

/**
 * 确保 MySQL 数据库存在
 * 使用 mysql2/promise 直接连接，不依赖连接池
 *
 * @param config MySQL 连接配置（不含 database 时连接 root 创建数据库）
 */
export async function ensureMySqlDatabaseExists(config: MySqlPoolConfig): Promise<void> {
  const { database, ...connConfig } = config
  // 不传 database 则连接时不用 --database 参数
  const connection = await mysql.createConnection(connConfig)
  try {
    // 如果传了 database 就创建它
    if (database) {
      await connection.execute(
        `CREATE DATABASE IF NOT EXISTS \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
      )
    }
  } finally {
    await connection.end()
  }
}
