import { userRepository, FindUserCriteria } from '@/repository/UserRepository'
import { roleService } from '@/service/PermissionService'
import { jwtEncryption } from '@behind/utils'
import { UserInfo } from '@/types'
import Role from '@/schema/role'
import UserRole from '@/schema/userRole'
import sequelize from '@/config/db'

/**
 * 登录凭证
 */
export interface LoginCredentials {
  userName?: string
  phoneNumber?: string
  account?: string
  password?: string
}

/**
 * 登录结果
 */
export interface LoginResult {
  token: string
  userInfo: UserInfo
  /** 用户角色名列表（角色制权限模型） */
  roles: string[]
  /**
   * 是否需要改密：true 表示用户使用 md5 旧密码登录成功,
   * 需强制改密(下次登录时改写为 bcrypt)
   */
  needChangePassword?: boolean
}

/**
 * 创建用户数据
 */
export interface CreateUserData {
  userName?: string
  password?: string
  phoneNumber?: string
  email?: string
  avatar?: string
  gender?: string
  [key: string]: any
}

/**
 * 注册数据
 */
export interface RegisterData {
  userName: string
  email: string
  password: string
}

/**
 * 用户 Service
 * 处理用户相关的业务逻辑
 */
export class UserService {
  /**
   * 用户登录
   * @param credentials 登录凭证
   * @returns 登录结果
   * @throws Error 登录失败时抛出错误
   */
  async login(credentials: LoginCredentials): Promise<LoginResult> {
    const { userName, phoneNumber, account, password } = credentials

    // 验证至少提供一个账号标识
    if (!userName && !phoneNumber && !account) {
      throw new Error('账号错误：userName 或 phoneNumber 至少提供一个')
    }

    if (!password) {
      throw new Error('密码不能为空')
    }

    // 先查询用户（不带密码条件）
    let user: any = null
    if (userName) {
      user = await userRepository.findByUserName(userName)
    } else if (phoneNumber) {
      user = await userRepository.findByCredentials({ phoneNumber } as FindUserCriteria)
    } else if (account) {
      if (/^1[3-9]\d{9}$/.test(account)) {
        user = await userRepository.findByCredentials({ phoneNumber: account } as FindUserCriteria)
      } else {
        user = await userRepository.findByUserName(account)
      }
    }

    if (!user) {
      throw new Error('用户不存在或密码错误')
    }

    const plain = typeof user.toJSON === 'function' ? user.toJSON() : user

    // 检查账号状态
    if (plain.status === 0) {
      throw new Error('账号已被禁用')
    }

    // 密码校验：兼容 bcrypt 和旧 md5
    const pwdResult = await this.comparePassword(password, plain.password)
    if (!pwdResult.valid) {
      throw new Error('用户不存在或密码错误')
    }

    // 移除密码字段
    const { password: _, ...userWithoutPassword } = plain

    // 生成 JWT
    const token = jwtEncryption(userWithoutPassword)

    // 构建用户信息
    const userInfo: UserInfo = {
      id: plain.id,
      userName: plain.userName,
      avatar: plain.avatar,
      phoneNumber: plain.phoneNumber,
      email: plain.email,
      gender: plain.gender,
      status: plain.status,
      createdAt: plain.createdAt,
      updatedAt: plain.updatedAt,
    }

    // 获取用户角色（角色制权限模型）
    const roles = await roleService.getUserRoleNames(plain.id)

    return {
      token,
      userInfo,
      roles,
      needChangePassword: pwdResult.needChangePassword
    }
  }

  /**
   * 用户注册
   */
  async register(data: RegisterData) {
    const { userName, email, password } = data

    // 查重
    const existByName = await userRepository.findByUserName(userName)
    if (existByName) {
      throw new Error('用户名已存在')
    }

    const existByEmail = await userRepository.findByEmail(email)
    if (existByEmail) {
      throw new Error('邮箱已被注册')
    }

    // 查找默认角色
    const defaultRole = await Role.findOne({ where: { isDefault: true } })

    // 密码加密
    const bcrypt = require('bcryptjs')
    const hashedPassword = await bcrypt.hash(password, 10)

    const transaction = await sequelize.transaction()
    try {
      // 创建用户（双轨收敛：不再写 user.roleId，角色只写 user_roles）
      const user = await userRepository.createUser({
        userName,
        email,
        password: hashedPassword,
        status: 1,
      })

      // 分配默认角色到 user_roles 表
      if (defaultRole) {
        await UserRole.create({
          userId: user.id,
          roleId: defaultRole.id,
        }, { transaction })
      }

      await transaction.commit()

      return {
        id: user.id,
        userName: user.userName,
        email: user.email,
      }
    } catch (err) {
      await transaction.rollback()
      throw err
    }
  }

  /**
   * 密码比对（兼容 bcrypt 和 md5）
   * 前端发送明文密码，后端根据存储格式选择比对方式
   */
  private async comparePassword(plainPassword: string, hashedPassword: string): Promise<{ valid: boolean; needChangePassword?: boolean }> {
    // bcrypt 格式：以 $2 开头
    if (hashedPassword.startsWith('$2')) {
      const bcrypt = require('bcryptjs')
      const valid = await bcrypt.compare(plainPassword, hashedPassword)
      return { valid }
    }
    // 旧 md5 格式：32位十六进制（存储的是 md5(明文)）
    if (/^[a-f0-9]{32}$/i.test(hashedPassword)) {
      const md5 = require('md5')
      const valid = md5(plainPassword) === hashedPassword
      // md5 账户登录成功 → 标记需强制改密
      return { valid, needChangePassword: valid }
    }
    return { valid: false }
  }

  /**
   * 修改用户状态
   */
  async updateStatus(userId: string, status: number, currentUserId?: string) {
    const user = await userRepository.findById(userId)
    if (!user) {
      throw new Error('用户不存在')
    }

    const plain = typeof user.toJSON === 'function' ? user.toJSON() : user

    // 禁止修改 admin 状态（双轨收敛：isAdmin 列已删，改查 user_roles 含启用 admin 角色）
    if (await roleService.isSuperAdmin(String(userId))) {
      throw new Error('禁止修改管理员状态')
    }

    // 禁止将自己禁用
    if (currentUserId && userId === String(currentUserId)) {
      throw new Error('禁止将自己禁用')
    }

    await userRepository.updateUser(userId, { status })
  }

  /**
   * 获取用户详情
   */
  async getUserDetail(id: string) {
    const user = await userRepository.findById(id)
    if (!user) {
      throw new Error('用户不存在')
    }
    const plain = typeof user.toJSON === 'function' ? user.toJSON() : user
    const { password: _, ...result } = plain
    return result
  }

  /**
   * 更新用户信息
   */
  async updateUserInfo(id: string, data: { userName?: string; email?: string; phoneNumber?: string; avatar?: string }) {
    // 查重
    if (data.userName) {
      const exist = await userRepository.findByUserName(data.userName)
      if (exist && String(exist.id) !== String(id)) {
        throw new Error('用户名已存在')
      }
    }
    if (data.email) {
      const exist = await userRepository.findByEmail(data.email)
      if (exist && String(exist.id) !== String(id)) {
        throw new Error('邮箱已被注册')
      }
    }

    const user = await userRepository.updateUser(id, data)
    if (!user) {
      throw new Error('用户不存在')
    }
    return user
  }

  // changeUserRole 已删除（2026-11-19 双轨收敛 §8.2/§8.3）：
  // 先删后插旧实现且无前端调用方，用户-角色分配唯一入口 = POST /role/assign（diff 增量）

  /**
   * 重置用户密码
   */
  async resetPassword(userId: string, newPassword: string) {
    const user = await userRepository.findById(userId)
    if (!user) {
      throw new Error('用户不存在')
    }

    const bcrypt = require('bcryptjs')
    const hashedPassword = await bcrypt.hash(newPassword, 10)
    await userRepository.updateUser(userId, { password: hashedPassword })
  }

  /**
   * 管理员代解绑指定账号的 GitHub 绑定（清 githubId/githubLogin）
   * 自我解绑走 AuthGithub DELETE /auth/github/bind（当前登录人语义），此处为管理侧入口
   */
  async unbindGithub(userId: string) {
    const user = await userRepository.findById(userId)
    if (!user) {
      throw new Error('用户不存在')
    }
    if (!user.githubId) {
      throw new Error('该账号未绑定 GitHub')
    }
    await user.update({ githubId: null, githubLogin: null } as any)
  }

  /**
   * 修改自己的密码(需校验旧密码)
   * @param userId 用户 ID
   * @param oldPassword 旧密码
   * @param newPassword 新密码
   */
  async changeOwnPassword(userId: string, oldPassword: string, newPassword: string) {
    const user = await userRepository.findById(userId)
    if (!user) {
      throw new Error('用户不存在')
    }

    // 校验旧密码（兼容 bcrypt/md5）
    const plain = typeof user.toJSON === 'function' ? user.toJSON() : user
    const isValid = await this.comparePassword(oldPassword, plain.password)
    // 2026-11-09 修复：原 `if (!isValid)` 判断的是返回对象（恒真值），旧密码校验是死代码，
    // 错误旧密码也能改密（测试 svc 用例⑩实证）。改为校验 .valid 字段。
    if (!isValid.valid) {
      throw new Error('原密码不正确')
    }

    // 允许新旧密码相同（2026-12-10）：强制升级场景（md5→bcrypt）下，用户原样提交当前密码即可完成
    // 存储算法升级——下方仍走 bcrypt.hash 重新加盐，库内哈希值必变，并非"什么都没做"。
    // 明文相等仅表示该次只升级存储、不换凭证，不构成安全回退，故此处不再拦截。

    // 加密新密码并更新
    const bcrypt = require('bcryptjs')
    const hashedPassword = await bcrypt.hash(newPassword, 10)
    await userRepository.updateUser(userId, { password: hashedPassword })
  }

  /**
   * 创建用户
   * @param userData 用户数据
   * @returns 创建的用户
   */
  async create(userData: CreateUserData) {
    const { password, ...restData } = userData

    if (!password) {
      throw new Error('密码不能为空')
    }

    // 入库必须 bcrypt 哈希（登录按 $2b$ 前缀识别比对，明文会导致创建的账号无法登录）
    const bcrypt = require('bcryptjs')
    const hashedPassword = await bcrypt.hash(password, 10)

    return await userRepository.create({
      ...restData,
      password: hashedPassword,
      status: restData.status
    })
  }

  /**
   * 获取用户列表
   * @param current 当前页
   * @param size 每页大小
   * @returns 分页结果（含 roles：需求 §8.1——用户表格「角色」列恒显示 - 的根因修复；
   *          一次批量查 user_roles + roles 内存组装，防 N+1）
   */
  async getUserList(current: number, size: number) {
    const result = await userRepository.findUserList(current, size)
    const records = result.records as unknown as Array<Record<string, any>>
    const userIds = records.map(r => String(r.id))
    if (userIds.length === 0) {
      return { ...result, records: [] }
    }

    const userRoles = await UserRole.findAll({ where: { userId: userIds } })
    const roleIds = [...new Set(userRoles.map(ur => String(ur.roleId)))]
    const roles = roleIds.length > 0 ? await Role.findAll({ where: { id: roleIds } }) : []
    const roleMap = new Map(roles.map(r => [String(r.id), r]))
    const grouped = new Map<string, Role[]>()
    for (const ur of userRoles) {
      const role = roleMap.get(String(ur.roleId))
      if (!role) continue
      const key = String(ur.userId)
      const bucket = grouped.get(key) || []
      bucket.push(role)
      grouped.set(key, bucket)
    }

    const plainRecords = records.map(r => {
      const plain = typeof r.toJSON === 'function' ? r.toJSON() : { ...r }
      return {
        ...plain,
        roles: (grouped.get(String(r.id)) || []).map(role => ({
          id: role.id,
          name: role.name,
          displayName: role.displayName,
          status: role.status
        }))
      }
    })
    return { ...result, records: plainRecords }
  }

  /**
   * 更新用户
   * @param id 用户 ID
   * @param userData 用户数据
   * @returns 更新后的用户
   */
  async update(id: string, userData: Partial<CreateUserData>) {
    return await userRepository.updateUser(id, {
      ...userData,
      status: userData.status
    })
  }

  /**
   * 删除用户
   * @param id 用户 ID
   * @returns 删除的记录数
   */
  async deleteUser(id: string): Promise<number> {
    return await userRepository.deleteById(id)
  }

  /**
   * 检查用户是否存在
   * @param id 用户 ID
   * @returns 是否存在
   */
  async checkUserExists(id: string): Promise<boolean> {
    const user = await userRepository.findById(id)
    return !!user
  }
}

export const userService = new UserService()
