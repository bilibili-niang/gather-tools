// 本地 MAC 查看方法指引数据（E 类：浏览器读不到 MAC，本页为各系统自查指引）
import type { MemoSection } from '../components/ContentMemoShell/index'

export const MAC_GUIDE: MemoSection[] = [
  {
    id: 'windows',
    title: 'Windows',
    items: [
      { term: 'ipconfig /all', desc: '命令行查看「物理地址」即 MAC' },
      { term: 'getmac /v', desc: '只列 MAC 的简洁命令' },
      { term: '设置 → 网络和 Internet → 高级网络设置 → 查看网络属性', desc: '图形界面路径' }
    ]
  },
  {
    id: 'macos',
    title: 'macOS',
    items: [
      { term: 'ifconfig en0 | grep ether', desc: 'Wi-Fi 网卡的 MAC（en0）' },
      { term: 'networksetup -listallhardwareports', desc: '列出所有网卡与其 MAC' },
      { term: '系统设置 → 网络 → 详细信息 → 硬件', desc: '图形界面路径' }
    ]
  },
  {
    id: 'linux',
    title: 'Linux',
    items: [
      { term: 'ip link show', desc: '现代命令；link/ether 后即 MAC' },
      { term: 'cat /sys/class/net/eth0/address', desc: '直接读内核暴露的地址' },
      { term: 'ifconfig -a / hwinfo --network', desc: '传统/详细方式' }
    ]
  },
  {
    id: 'mobile',
    title: '手机',
    items: [
      { term: 'iOS：设置 → 通用 → 关于本机 → 无线局域网地址', desc: 'Wi-Fi MAC（iOS 14+ 默认按网络随机化）' },
      { term: 'Android：设置 → 关于手机 → 状态信息 → WLAN MAC', desc: '不同厂商路径略有差异，搜「MAC」最快' }
    ]
  },
  {
    id: 'why',
    title: '为什么网页读不到',
    items: [
      { term: '浏览器安全模型', desc: 'Web 标准未提供任何读取网卡 MAC 的 API（防止设备指纹追踪）' },
      { term: 'WebRTC 只能拿 IP', desc: 'WebRTC 能枚举本机 IP，但拿不到链路层 MAC' },
      { term: '随机化 MAC', desc: '现代系统对每个 Wi-Fi 使用随机 MAC，物理 MAC 意义也在弱化' }
    ]
  }
]
