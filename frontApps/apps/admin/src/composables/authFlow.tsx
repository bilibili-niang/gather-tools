import { reactive, ref } from 'vue'
import router from '@/router'
import { Input, message, Button } from '@pkg/ui'
import { $login, $register, $changeOwnPassword } from '@/api'
import { GITHUB_OAUTH_BASE } from '@/api/github'
import request from '@/api/request'
import { useModal } from '@pkg/core'
import { bridgeT } from '@pkg/utils'
import { useAuthStore, type UserInfo } from '@/store/auth'
import { useUserStore } from '@pkg/core'
import './authFlow.scss'

/** useModal 实例形态（@pkg/core useModal 返回：close/destroy/update/setLoading，均可选；无 open——创建即自动打开） */
type ModalCtrl = ReturnType<typeof useModal>

/** GitHub OAuth 配置探测响应（后端 AuthGithubController.config：ctxBody.data = { enabled }） */
interface GithubOauthConfig {
  enabled: boolean
}

// 全局登录弹窗可见状态
export const loginVisible = ref(false)

// 待预填到登录框的用户名（注册成功后传递）
const pendingUserName = ref('')

// 待跳转的受保护路由
export let pendingPath: string | null = null

// 登录等待队列（用于请求 401 后等待登录再重试）。
// 2026-12-15 修复：waiter 必须同时携带 reject——用户点「取消」关闭登录弹窗时
// 要唤醒所有等待者（以 reject 表「登录已取消」），否则 request.ts 里的
// `await waitForLogin()` 永久 pending，表现为「搜索中…」一直转圈、按钮无响应。
type LoginWaiter = { resolve: () => void; reject: (reason?: unknown) => void }
const loginWaiters: LoginWaiter[] = []

let ctrl: ModalCtrl | null = null
/** GitHub 登录是否开放（后端探测 github_oauth 配置；弹窗打开时异步拉取） */
const githubEnabled = ref(false)
const probeGithubEnabled = async () => {
  try {
    const res = await request<GithubOauthConfig>({ url: `${GITHUB_OAUTH_BASE}/api/auth/github/config`, method: 'get', noToken: true })
    githubEnabled.value = !!res.data.enabled
  } catch {
    githubEnabled.value = false
  }
}
const openGithubOauth = () => {
  // front：携带当前 origin 供后端白名单校验后随 state 回跳（本地开发落回 localhost）
  window.location.href = `${GITHUB_OAUTH_BASE}/api/auth/github?front=${encodeURIComponent(window.location.origin)}`
}
let isSubmitting = false
let hasShownSuccess = false

// 注册状态：email / userName / password / confirmPassword
const registerState = reactive({
  email: '',
  userName: '',
  password: '',
  confirmPassword: '',
  loading: false,
})

/** 登录态双状态源唯一映射：app authStore（UserInfo）→ @pkg/core userStore（IUserInfo）。
 *  双写架构属 @pkg/core 边界，保留；映射只允许存在于本函数，禁止散落复制 */
function syncCoreUserStore(userInfo: UserInfo) {
  const userStore = useUserStore()
  userStore.userInfo = {
    id: userInfo.id,
    account: userInfo.userName,
    name: userInfo.userName,
    avatar: userInfo.avatar ?? null,
    phone: '',
    realName: null,
    status: 1,
  }
}

function ensureModal() {
  if (ctrl) return ctrl
  const state = reactive({ userName: pendingUserName.value || '', password: '', loading: false })
  const auth = useAuthStore()

  // 切换到注册表单
  const switchToRegister = () => {
    ensureModal().close?.()
    registerState.email = ''
    registerState.userName = state.userName
    registerState.password = ''
    registerState.confirmPassword = ''
    // useModal 创建即自动打开（实例无 open 方法），loginVisible 只作全局状态标记
    ensureRegisterModal()
    loginVisible.value = true
  }

  const submit = async () => {
    if (isSubmitting) return // 防止重复提交
    if (!state.userName || !state.password) {
      message.error(bridgeT('auth.login.needAccount', '请输入用户名与密码'))
      return
    }
    try {
      isSubmitting = true
      state.loading = true
      const res = await $login({ userName: state.userName, password: state.password })
      if (res.success) {
        const { token, userInfo, needChangePassword } = res.data
        auth.setAuth(token, userInfo)
        // 初始化权限数据（异步，不阻塞登录流程）
        auth.initPermission().catch(() => { /* 权限初始化失败不阻塞 */ })
        pendingUserName.value = ''
        // 同步更新 core 包中的 userStore，确保头像区域立即显示
        try {
          syncCoreUserStore(userInfo)
        } catch (e) {
          console.warn('[authFlow] core userStore 同步失败（store 可能未初始化）', e)
        }
        // 防止重复显示登录成功提示
        if (!hasShownSuccess) {
          hasShownSuccess = true
          message.success(bridgeT('auth.login.success', '登录成功'))
        }
        // needChangePassword 断链修复（2026-11-19 P2）：md5 老密码登录成功 → 强制改密弹窗
        // （后端 bcrypt 升级机制自 2026-10 就绪，此前前端从未消费该标志）
        if (needChangePassword) {
          ensureForceChangePasswordModal(state.userName, state.password)
          return // 改密完成前不关闭登录态（token 已 setAuth，改密后走登出重登）
        }
        notifyLoginSuccess()
      } else {
        message.error(res.msg || bridgeT('auth.login.failed', '登录失败'))
      }
    } catch (e: any) {
      message.error(e?.message || bridgeT('auth.requestFailed', '请求失败'))
    } finally {
      state.loading = false
      isSubmitting = false
    }
  }

  ctrl = useModal({
    title: bridgeT('auth.login.title', '登录'),
    width: 420,
    rootClassName: 'login-modal',
    afterClose: () => {
      // 弹窗关闭后重置 ctrl，下次调用时会重新创建
      ctrl = null
    },
    content: () => (
      <form
        onSubmit={(e) => {
          e.preventDefault()
          e.stopPropagation()
          submit()
        }}
      >
        <div class="login-modal__form">
          {/* name/autocomplete 是浏览器密码管理器的识别信号：缺失时 Chrome 既不自动填充也不弹保存 */}
          <Input
            label={bridgeT('auth.field.userName', '用户名')}
            hideDetails
            name="username"
            autocomplete="username"
            modelValue={state.userName}
            onUpdate:modelValue={(v: string) => (state.userName = v)}
          />
          <Input
            label={bridgeT('auth.field.password', '密码')}
            type="password"
            hideDetails
            name="password"
            autocomplete="current-password"
            modelValue={state.password}
            onUpdate:modelValue={(v: string) => (state.password = v)}
          />
          {/* 隐形原生提交钮：Enter 触发表单原生提交，Chrome 据此识别登录动作并弹保存 */}
          {/* 本项目 Vue JSX 类型表用全小写 tabindex（camelCase tabIndex 不在 ButtonHTMLAttributes 上） */}
          <button type="submit" class="login-modal__submit-hidden" aria-hidden="true" tabindex={-1} />
          <div class="login-modal__divider"><span>{bridgeT('auth.login.or', '或')}</span></div>
          {githubEnabled.value && (
            <button
              type="button"
              class="login-modal__github"
              onClick={() => openGithubOauth()}
            >
            <svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true">
              <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
            </svg>
            {bridgeT('auth.login.github', '使用 GitHub 登录')}
            </button>
          )}
          <div class="login-modal__footer">
            <Button type="link" size="small" onClick={switchToRegister}>
              {bridgeT('auth.login.toRegister', '还没有账号？立即注册')}
            </Button>
          </div>
        </div>
      </form>
    ),
    actions: () => (
      <div class="login-modal__actions">
        <Button variant="text"
                disabled={state.loading}
                onClick={() => closeLoginModal()}>{bridgeT('common.cancel', '取消')}</Button>
        <Button color="primary"
                loading={state.loading}
                onClick={(e: Event) => {
                  e.preventDefault()
                  e.stopPropagation()
                  submit()
                }}>{bridgeT('auth.login.submit', '登录')}</Button>
      </div>
    )
  })
  return ctrl
}

// 注册弹窗
let registerCtrl: ModalCtrl | null = null

export function ensureRegisterModal() {
  if (registerCtrl) return registerCtrl

  const doRegister = async () => {
    if (isSubmitting) return
    const { email, userName, password, confirmPassword } = registerState

    if (!email) {
      message.error(bridgeT('auth.register.needEmail', '请输入邮箱'))
      return
    }
    if (!userName || userName.length < 2 || userName.length > 10) {
      message.error(bridgeT('auth.register.userNameRule', '用户名需2-10位'))
      return
    }
    if (!password || password.length < 6 || password.length > 20) {
      message.error(bridgeT('auth.register.passwordRule', '密码长度需6-20位'))
      return
    }
    if (password !== confirmPassword) {
      message.error(bridgeT('auth.register.mismatch', '两次密码输入不一致'))
      return
    }

    try {
      isSubmitting = true
      registerState.loading = true
      const res = await $register({ userName, email, password })
      if (res.success) {
        message.success(bridgeT('auth.register.success', '注册成功，请登录'))
        // 关闭注册弹窗，打开登录弹窗并预填用户名
        ensureRegisterModal()?.close?.()
        registerVisible.value = false
        pendingUserName.value = userName
        ensureModal()
        loginVisible.value = true
      } else {
        message.error(res.msg || bridgeT('auth.register.failed', '注册失败'))
      }
    } catch (e: any) {
      message.error(e?.message || bridgeT('auth.register.failed', '注册失败'))
    } finally {
      registerState.loading = false
      isSubmitting = false
    }
  }

  // 切换回登录
  const switchToLogin = () => {
    ensureRegisterModal()?.close?.()
    registerVisible.value = false
    ensureModal()
    loginVisible.value = true
  }

  registerCtrl = useModal({
    title: bridgeT('auth.register.title', '注册账号'),
    width: 420,
    rootClassName: 'register-modal',
    afterClose: () => {
      // 弹窗关闭后重置 registerCtrl，下次调用时会重新创建
      registerCtrl = null
    },
    content: () => (
      <form
        onSubmit={(e) => {
          e.preventDefault()
          e.stopPropagation()
          doRegister()
        }}
      >
        <div class="login-modal__form">
          <Input
            label={bridgeT('auth.field.email', '邮箱')}
            type="email"
            variant="outlined"
            density="comfortable"
            hideDetails
            name="email"
            autocomplete="email"
            modelValue={registerState.email}
            onUpdate:modelValue={(v: string) => (registerState.email = v)}
          />
          <Input
            label={bridgeT('auth.field.userName', '用户名')}
            variant="outlined"
            density="comfortable"
            hideDetails
            name="username"
            autocomplete="username"
            modelValue={registerState.userName}
            onUpdate:modelValue={(v: string) => (registerState.userName = v)}
          />
          <Input
            label={bridgeT('auth.field.password', '密码')}
            type="password"
            variant="outlined"
            density="comfortable"
            hideDetails
            name="new-password"
            autocomplete="new-password"
            modelValue={registerState.password}
            onUpdate:modelValue={(v: string) => (registerState.password = v)}
          />
          <Input
            label={bridgeT('auth.field.confirmPassword', '确认密码')}
            type="password"
            variant="outlined"
            density="comfortable"
            hideDetails
            name="new-password-confirm"
            autocomplete="new-password"
            modelValue={registerState.confirmPassword}
            onUpdate:modelValue={(v: string) => (registerState.confirmPassword = v)}
          />
          {/* 本项目 Vue JSX 类型表用全小写 tabindex（camelCase tabIndex 不在 ButtonHTMLAttributes 上） */}
          <button type="submit" class="login-modal__submit-hidden" aria-hidden="true" tabindex={-1} />
          <div class="login-modal__footer">
            <Button type="link" size="small" onClick={switchToLogin}>
              {bridgeT('auth.register.toLogin', '已有账号？立即登录')}
            </Button>
          </div>
        </div>
      </form>
    ),
    actions: () => (
      <div class="login-modal__actions">
        <Button variant="text"
                disabled={registerState.loading}
                onClick={() => {
                  ensureRegisterModal()?.close?.()
                  registerVisible.value = false
                }}>
          {bridgeT('common.cancel', '取消')}
        </Button>
        <Button color="primary"
                loading={registerState.loading}
                onClick={(e: Event) => {
                  e.preventDefault()
                  e.stopPropagation()
                  doRegister()
                }}>
          {bridgeT('auth.register.submit', '注册')}
        </Button>
      </div>
    )
  })
  return registerCtrl
}

export const registerVisible = ref(false)

export function openLoginModal() {
  // 重置登录成功提示标志
  hasShownSuccess = false
  pendingUserName.value = ''
  // ensureModal() 内部 useModal() 会自动打开弹窗，无需调用 open()
  ensureModal()
  loginVisible.value = true
  void probeGithubEnabled()
}

export function closeLoginModal() {
  ensureModal().close?.()
  loginVisible.value = false
  // 取消登录 = 唤醒所有等待者并置为 reject（取消语义）。
  // 关键：不能让 waiter 悬而未决——request.ts 的 401 分支 `await waitForLogin()`
  // 会一直 pending，导致原请求永不 settle、调用方 finally 不执行（「搜索中…」永久转圈）。
  // reject 会被 request.ts 的 try/catch 吞掉并继续走 reject(error)，链路正常收尾。
  rejectAllLoginWaiters()
}

/** 以「登录已取消」唤醒全部等待者（关闭弹窗 / 点取消时调用） */
function rejectAllLoginWaiters() {
  while (loginWaiters.length) {
    const waiter = loginWaiters.shift()!
    try {
      waiter.reject(new Error('登录已取消'))
    } catch (_e) {
      void 0
    }
  }
}

export function waitForLogin(): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    loginWaiters.push({ resolve, reject })
  })
}

export function notifyLoginSuccess() {
  // 唤醒所有等待者（登录成功 → resolve，请求会用新 token 自动重试）
  while (loginWaiters.length) {
    const waiter = loginWaiters.shift()!
    try {
      waiter.resolve()
    } catch (_e) {
      void 0
    }
  }
  // 再关弹窗：此时 waiters 已清空，closeLoginModal 里的 rejectAll 不会误伤刚 resolve 的请求
  closeLoginModal()
  // 如果存在待跳转路径，登录成功后自动重定向
  if (pendingPath) {
    const target = pendingPath
    pendingPath = null
    router.replace(target)
  }
}

// ============ 强制改密弹窗（needChangePassword 断链修复，2026-11-19 P2） ============
// 后端 md5→bcrypt 升级机制（login 返回 needChangePassword:true）自上线起前端无人消费，
// md5 老密码用户登录后无任何改密引导——本弹窗补齐链路：改密成功 → 登出 → 重新登录

let forcePwdCtrl: ModalCtrl | null = null
const forcePwdState = reactive({ oldPassword: '', newPassword: '', confirmPassword: '', loading: false })

function ensureForceChangePasswordModal(userName: string, oldPwd: string) {
  if (forcePwdCtrl) return forcePwdCtrl
  // md5 老密码已知（登录时输入），预填旧密码只让用户输两遍新密码
  forcePwdState.oldPassword = oldPwd
  forcePwdState.newPassword = ''
  forcePwdState.confirmPassword = ''
  forcePwdState.loading = false

  const doChange = async () => {
    const { oldPassword, newPassword, confirmPassword } = forcePwdState
    if (!newPassword || newPassword.length < 6 || newPassword.length > 20) {
      message.error(bridgeT('auth.forcePwd.lengthRule', '新密码长度需6-20位'))
      return
    }
    if (newPassword !== confirmPassword) {
      message.error(bridgeT('auth.forcePwd.mismatch', '两次输入的新密码不一致'))
      return
    }
    // 允许新密码与当前密码相同（2026-12-10）：本弹窗目的是把 md5 存量升级为 bcrypt 存储，
    // 原样提交当前密码即可完成升级（后端 rehash 会换盐），不换凭证不构成安全回退。
    try {
      forcePwdState.loading = true
      const res = await $changeOwnPassword({ oldPassword, newPassword })
      if (res.success) {
        message.success(bridgeT('auth.forcePwd.success', '密码已更新（旧密码已升级为安全存储），请重新登录'))
        forcePwdCtrl?.close?.()
        forcePwdCtrl = null
        // 密码哈希算法已切换，旧 token 对应的凭证语义已失效——登出强制重登
        const authStore = useAuthStore()
        await authStore.logout()
        ensureModal()
        loginVisible.value = true
        pendingUserName.value = userName
      } else {
        message.error(res.msg || bridgeT('auth.forcePwd.failed', '修改密码失败'))
      }
    } catch (e: any) {
      message.error(e?.message || bridgeT('auth.forcePwd.failed', '修改密码失败'))
    } finally {
      forcePwdState.loading = false
    }
  }

  forcePwdCtrl = useModal({
    title: bridgeT('auth.forcePwd.title', '安全升级：请修改密码'),
    width: 420,
    closable: false, // 强制改密不可跳过（md5 存量密码必须升级）
    maskClosable: false,
    afterClose: () => {
      forcePwdCtrl = null
    },
    content: () => (
      <div class="login-modal__form">
        <p class="login-modal__hint">
          {bridgeT('auth.forcePwd.hint', '检测到您的账号仍在使用旧版密码存储，为保障账号安全已自动升级存储方案，请设置新密码后重新登录。')}
        </p>
        <Input
          label={bridgeT('auth.field.currentPassword', '当前密码')}
          type="password"
          name="current-password"
          autocomplete="current-password"
          value={forcePwdState.oldPassword}
          onUpdate:value={(v: string) => (forcePwdState.oldPassword = v)}
        />
        <Input
          label={bridgeT('auth.field.newPassword', '新密码')}
          type="password"
          name="new-password"
          autocomplete="new-password"
          placeholder={bridgeT('auth.forcePwd.placeholder', '6-20 位')}
          value={forcePwdState.newPassword}
          onUpdate:value={(v: string) => (forcePwdState.newPassword = v)}
        />
        <Input
          label={bridgeT('auth.field.confirmNewPassword', '确认新密码')}
          type="password"
          name="new-password"
          autocomplete="new-password"
          value={forcePwdState.confirmPassword}
          onUpdate:value={(v: string) => (forcePwdState.confirmPassword = v)}
        />
        <Button color="primary" loading={forcePwdState.loading} onClick={doChange}>
          {bridgeT('auth.forcePwd.submit', '确认修改并重新登录')}
        </Button>
      </div>
    )
  })
  return forcePwdCtrl
}
