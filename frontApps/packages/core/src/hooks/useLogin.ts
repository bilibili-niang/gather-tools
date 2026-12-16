import { triggerLoginRequired } from '../router/loginRequired'

/** 清除本地登录态并打开登录入口（admin 为登录弹窗）——core 请求层 401 时调用 */
export default () => {
  localStorage.removeItem('Blade-Auth')
  triggerLoginRequired()
}
