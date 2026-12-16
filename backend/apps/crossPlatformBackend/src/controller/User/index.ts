import { Context } from 'koa'
import { body, middlewares, ParsedArgs, responses, routeConfig } from 'koa-swagger-decorator'
import { registerRateLimit } from '@/middleware'
import {
  CreateUserReq,
  CreateUserRes,
  DeleteUserQuery,
  DeleteUserRes,
  IDeleteUserQuery,
  LoginReq,
  UserListRes,
  UserLoginRes,
  RegisterReq,
  RegisterRes,
  UpdateStatusReq,
  UpdateUserReq,
  ResetPasswordReq,
  UserDetailRes,
  UpdateStatusRes,
  UpdateUserRes,
  ResetPasswordRes,
  UnbindGithubRes,
  ChangeOwnPasswordReq,
  ChangeOwnPasswordRes,
  IRegisterReq,
  IUpdateStatusReq,
  IUpdateUserReq,
  IResetPasswordReq,
  IChangeOwnPasswordReq,
} from './type'
import { ICreateUserReq, ILoginReq } from '@/controller/User/type'
import { userService } from '@/service/UserService'
import { ctxBody, ResponseCode } from '@/utils'
import { headerParams, paginationQuery } from '@/controller/common/queryType'
import { jwtMust } from '@/middleware'
import { permMust } from '@/middleware/permission'

/**
 * 用户控制器
 * 只负责：接收请求、调用 Service、返回响应
 */
class UserController {
  /**
   * 创建用户
   */
  @routeConfig({
    method: 'post',
    path: '/user/create',
    summary: '创建用户',
    tags: ['用户'],
  })
  @middlewares([jwtMust, permMust('user:create')])
  @body(CreateUserReq)
  @responses(CreateUserRes)
  async CreateUser(ctx: Context, args: ParsedArgs<ICreateUserReq>) {
    try {
      const res = await userService.create(args.body)
      ctx.body = ctxBody({
        success: true,
        code: ResponseCode.OK,
        msg: '创建用户成功',
        data: res
      })
    } catch (e: unknown) {
      const error = e as { message?: string; errors?: Array<{ message: string }> }
      ctx.body = ctxBody({
        success: false,
        code: ResponseCode.INTERNAL_ERROR,
        msg: error.message || '创建用户失败',
        data: error?.errors?.[0]?.message
      })
    }
  }

  /**
   * 用户登录
   */
  @routeConfig({
    method: 'post',
    path: '/user/login',
    summary: '用户登录',
    tags: ['用户', '登录']
  })
  @body(LoginReq)
  @responses(UserLoginRes)
  async UserLogin(ctx: Context, args: ParsedArgs<ILoginReq>) {
    try {
      const result = await userService.login(args.body)
      ctx.body = ctxBody({
        success: true,
        code: ResponseCode.OK,
        msg: '用户登录成功',
        data: result
      })
    } catch (e: unknown) {
      const error = e as { message?: string }
      ctx.body = ctxBody({
        success: false,
        code: ResponseCode.INTERNAL_ERROR,
        msg: error.message || '用户登录失败',
        data: null
      })
    }
  }

  /**
   * 获取用户列表
   */
  @routeConfig({
    method: 'get',
    path: '/user/list',
    summary: '用户列表',
    tags: ['用户'],
    request: {
      headers: headerParams(),
      query: paginationQuery()
    },
  })
  @middlewares([jwtMust, permMust('user:list')])
  @responses(UserListRes)
  async getUserList(ctx: Context) {
    try {
      const parsed = ctx.parsed?.query || {}
      const size = Math.trunc(Number(parsed.size)) || 10
      const current = Math.trunc(Number(parsed.current)) || Math.trunc(Number(parsed.page)) || 1

      const result = await userService.getUserList(current, size)

      ctx.body = ctxBody({
        success: true,
        code: ResponseCode.OK,
        msg: '查询用户列表成功',
        data: {
          records: result.records,
          total: result.total,
          current: result.current,
          size: result.size,
          pages: result.pages
        }
      })
    } catch (e: unknown) {
      const error = e as { message?: string }
      ctx.body = ctxBody({
        success: false,
        code: ResponseCode.INTERNAL_ERROR,
        msg: error.message || '查询用户列表失败',
        data: null
      })
    }
  }

  /**
   * 删除指定用户
   */
  @routeConfig({
    method: 'delete',
    path: '/user/delete',
    summary: '删除指定用户',
    tags: ['用户'],
    request: {
      headers: headerParams(),
      query: DeleteUserQuery
    }
  })
  @middlewares([jwtMust, permMust('user:delete')])
  @responses(DeleteUserRes)
  async deleteUser(ctx: Context, args: ParsedArgs<IDeleteUserQuery>) {
    try {
      const { id } = args.query
      const res = await userService.deleteUser(id)

      if (res === 0) {
        ctx.body = ctxBody({
          success: false,
          code: ResponseCode.INTERNAL_ERROR,
          msg: '删除用户失败，指定的用户不存在',
          data: res
        })
      } else {
        ctx.body = ctxBody({
          success: true,
          code: ResponseCode.OK,
          msg: '删除用户成功'
        })
      }
    } catch (e: unknown) {
      const error = e as { message?: string }
      ctx.body = ctxBody({
        success: false,
        code: ResponseCode.INTERNAL_ERROR,
        msg: error.message || '删除用户失败',
        data: null
      })
    }
  }

  /**
   * 用户注册
   */
  @routeConfig({
    method: 'post',
    path: '/user/register',
    summary: '用户注册',
    tags: ['用户', '注册']
  })
  @body(RegisterReq)
  @responses(RegisterRes)
  @middlewares([registerRateLimit()])
  async register(ctx: Context, args: ParsedArgs<IRegisterReq>) {
    try {
      const { userName, email, password } = args.body
      const result = await userService.register({ userName, email, password })
      ctx.body = ctxBody({
        success: true,
        code: ResponseCode.OK,
        msg: '注册成功',
        data: result
      })
    } catch (e: unknown) {
      const error = e as { message?: string }
      const code = error.message?.includes('已存在') ? ResponseCode.CONFLICT : ResponseCode.INTERNAL_ERROR
      ctx.body = ctxBody({
        success: false,
        code,
        msg: error.message || '注册失败',
        data: null
      })
    }
  }

  /**
   * 修改用户状态
   */
  @routeConfig({
    method: 'put',
    path: '/user/status',
    summary: '修改用户状态',
    tags: ['用户']
  })
  @body(UpdateStatusReq)
  @responses(UpdateStatusRes)
  @middlewares([jwtMust, permMust('user:status')])
  async updateUserStatus(ctx: Context, args: ParsedArgs<IUpdateStatusReq>) {
    try {
      const { id, status } = args.body
      await userService.updateStatus(id, status, ctx.state.user?.id)
      ctx.body = ctxBody({
        success: true,
        code: ResponseCode.OK,
        msg: '更新成功',
        data: null
      })
    } catch (e: unknown) {
      const error = e as { message?: string }
      const code = error.message?.includes('禁止') ? ResponseCode.FORBIDDEN : ResponseCode.BAD_REQUEST
      ctx.body = ctxBody({
        success: false,
        code,
        msg: error.message || '更新失败',
        data: null
      })
    }
  }

  /**
   * 获取用户详情
   */
  @routeConfig({
    method: 'get',
    path: '/user/detail/:id',
    summary: '获取用户详情',
    tags: ['用户'],
    request: {
      headers: headerParams()
    }
  })
  @middlewares([jwtMust, permMust('user:detail')])
  @responses(UserDetailRes)
  async getUserDetail(ctx: Context) {
    try {
      const { id } = ctx.params
      const user = await userService.getUserDetail(id)
      ctx.body = ctxBody({
        success: true,
        code: ResponseCode.OK,
        msg: '获取成功',
        data: user
      })
    } catch (e: unknown) {
      const error = e as { message?: string }
      ctx.body = ctxBody({
        success: false,
        code: ResponseCode.INTERNAL_ERROR,
        msg: error.message || '获取失败',
        data: null
      })
    }
  }

  /**
   * 更新用户信息
   */
  @routeConfig({
    method: 'put',
    path: '/user/update/:id',
    summary: '更新用户信息',
    tags: ['用户']
  })
  @body(UpdateUserReq)
  @responses(UpdateUserRes)
  @middlewares([jwtMust, permMust('user:update')])
  async updateUser(ctx: Context, args: ParsedArgs<IUpdateUserReq>) {
    try {
      const { id } = ctx.params
      const user = await userService.updateUserInfo(id, args.body)
      ctx.body = ctxBody({
        success: true,
        code: ResponseCode.OK,
        msg: '更新成功',
        data: user
      })
    } catch (e: unknown) {
      const error = e as { message?: string }
      ctx.body = ctxBody({
        success: false,
        code: ResponseCode.INTERNAL_ERROR,
        msg: error.message || '更新失败',
        data: null
      })
    }
  }

  // PUT /user/role/:id（变更用户角色）已删除（2026-11-19 双轨收敛 §8.2）：
  // 无前端调用方 + 先删后插旧实现；用户-角色分配唯一入口 = POST /role/assign

  /**
   * 重置用户密码
   */
  @routeConfig({
    method: 'put',
    path: '/user/password/:id',
    summary: '重置用户密码',
    tags: ['用户']
  })
  @body(ResetPasswordReq)
  @responses(ResetPasswordRes)
  @middlewares([jwtMust, permMust('user:password')])
  async resetUserPassword(ctx: Context, args: ParsedArgs<IResetPasswordReq>) {
    try {
      const { id } = ctx.params
      await userService.resetPassword(id, args.body.password)
      ctx.body = ctxBody({
        success: true,
        code: ResponseCode.OK,
        msg: '密码重置成功',
        data: null
      })
    } catch (e: unknown) {
      const error = e as { message?: string }
      ctx.body = ctxBody({
        success: false,
        code: ResponseCode.INTERNAL_ERROR,
        msg: error.message || '重置失败',
        data: null
      })
    }
  }

  /**
   * 管理员代解绑指定账号的 GitHub 绑定
   * （自我解绑是 AuthGithub DELETE /auth/github/bind，管理侧入口在此）
   */
  @routeConfig({
    method: 'delete',
    path: '/user/github-bind/:id',
    summary: '解绑用户 GitHub 绑定（管理员）',
    tags: ['用户']
  })
  @responses(UnbindGithubRes)
  @middlewares([jwtMust, permMust('user:github-bind')])
  async unbindUserGithub(ctx: Context) {
    try {
      const { id } = ctx.params
      await userService.unbindGithub(id)
      ctx.body = ctxBody({
        success: true,
        code: ResponseCode.OK,
        msg: '已解绑',
        data: null
      })
    } catch (e: unknown) {
      const error = e as { message?: string }
      ctx.body = ctxBody({
        success: false,
        code: ResponseCode.INTERNAL_ERROR,
        msg: error.message || '解绑失败',
        data: null
      })
    }
  }

  /**
   * 自行修改密码（需验证旧密码）
   */
  @routeConfig({
    method: 'put',
    path: '/user/change-password',
    summary: '自行修改密码',
    tags: ['用户'],
  })
  @body(ChangeOwnPasswordReq)
  @responses(ChangeOwnPasswordRes)
  @middlewares([jwtMust])
  async changeOwnPassword(ctx: Context, args: ParsedArgs<IChangeOwnPasswordReq>) {
    try {
      const userId = ctx.state.user?.id
      if (!userId) {
        ctx.body = ctxBody({
          success: false,
          code: ResponseCode.UNAUTHORIZED,
          msg: '未登录',
          data: null
        })
        return
      }
      await userService.changeOwnPassword(userId, args.body.oldPassword, args.body.newPassword)
      ctx.body = ctxBody({
        success: true,
        code: ResponseCode.OK,
        msg: '密码修改成功',
        data: null
      })
    } catch (e: unknown) {
      const error = e as { message?: string }
      const code = error.message?.includes('原密码') ? ResponseCode.BAD_REQUEST : ResponseCode.INTERNAL_ERROR
      ctx.body = ctxBody({
        success: false,
        code,
        msg: error.message || '修改密码失败',
        data: null
      })
    }
  }
}

export { UserController }
