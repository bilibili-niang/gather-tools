// Windows 备忘录数据（E 类内容页）
import type { MemoSection } from '../components/ContentMemoShell/index'

export const WINDOWS_MEMO: MemoSection[] = [
  {
    id: 'run',
    title: 'Win+R 运行命令',
    items: [
      { term: 'cmd / powershell', desc: '终端' },
      { term: 'msconfig', desc: '系统配置（启动项、服务）' },
      { term: 'regedit', desc: '注册表编辑器（改动前备份）' },
      { term: 'services.msc', desc: '服务管理' },
      { term: 'devmgmt.msc', desc: '设备管理器' },
      { term: 'diskmgmt.msc', desc: '磁盘管理' },
      { term: 'ncpa.cpl', desc: '网络连接（网卡列表）' },
      { term: 'appwiz.cpl', desc: '程序与功能（卸载）' },
      { term: 'sysdm.cpl', desc: '系统属性（环境变量入口）' },
      { term: 'control', desc: '控制面板' }
    ]
  },
  {
    id: 'cmd',
    title: '常用终端命令',
    items: [
      { term: 'ipconfig /all', desc: '网络全量信息（含 MAC/DNS）' },
      { term: 'ipconfig /flushdns', desc: '清 DNS 缓存' },
      { term: 'ping -t host', desc: '持续 ping（Ctrl+C 停）' },
      { term: 'tracert host', desc: '路由追踪' },
      { term: 'netstat -ano | findstr :3000', desc: '查端口占用与 PID' },
      { term: 'taskkill /PID 1234 /F', desc: '按 PID 强杀进程' },
      { term: 'sfc /scannow', desc: '系统文件修复（管理员）' },
      { term: 'chkdsk D: /f', desc: '磁盘检查修复' },
      { term: 'shutdown /r /t 0', desc: '立即重启；/s 关机' },
      { term: 'wsl --shutdown', desc: '停 WSL（释放 vmmem 内存）' }
    ]
  },
  {
    id: 'shortcuts',
    title: '高频快捷键',
    items: [
      { term: 'Win + V', desc: '剪贴板历史（需开启）' },
      { term: 'Win + Shift + S', desc: '截图（区域）' },
      { term: 'Win + . ', desc: 'Emoji 面板' },
      { term: 'Win + D / Win + E', desc: '显示桌面 / 资源管理器' },
      { term: 'Win + L', desc: '锁屏' },
      { term: 'Ctrl + Shift + Esc', desc: '直接开任务管理器' },
      { term: 'Win + X', desc: '快速链接菜单（终端/设备管理器）' },
      { term: 'Alt + Enter', desc: '资源管理器里看文件属性' },
      { term: 'F2', desc: '重命名' },
      { term: 'Win + Tab', desc: '任务视图/虚拟桌面' }
    ]
  }
]
