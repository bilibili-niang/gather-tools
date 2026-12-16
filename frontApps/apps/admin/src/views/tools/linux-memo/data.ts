// Linux 备忘录数据（E 类内容页）
import type { MemoSection } from '../components/ContentMemoShell/index'

export const LINUX_MEMO: MemoSection[] = [
  {
    id: 'files',
    title: '文件与目录',
    items: [
      { term: 'ls -lah', desc: '全信息列表（含隐藏、人类可读大小）' },
      { term: 'cd - / cd ~', desc: '上一目录 / 家目录' },
      { term: 'cp -av src dst', desc: '递归复制并保留属性、显示过程' },
      { term: 'mv src dst', desc: '移动/重命名' },
      { term: 'rm -rf <dir>', desc: '递归强删（高危，先 pwd 确认）' },
      { term: 'mkdir -p a/b/c', desc: '递归建目录' },
      { term: 'find . -name "*.ts" -mtime -7', desc: '按名+7 天内修改查找' },
      { term: 'du -sh * | sort -h', desc: '当前目录各项大小排序' },
      { term: 'ln -s target link', desc: '软链接' },
      { term: 'rsync -avz --progress src/ dst/', desc: '增量同步（注意结尾斜杠语义）' }
    ]
  },
  {
    id: 'text',
    title: '文本处理',
    items: [
      { term: 'grep -rn "text" dir/', desc: '递归+行号搜索' },
      { term: 'grep -v "^#" conf | grep -v "^$"', desc: '去掉注释与空行' },
      { term: 'tail -f app.log', desc: '滚动跟踪日志；-n 200 看末 200 行' },
      { term: 'awk \'{print $1}\'', desc: '取第一列；-F, 指定逗号分隔' },
      { term: 'sort | uniq -c | sort -rn', desc: '计数去重排序（TopN 一把梭）' },
      { term: 'sed -i "s/old/new/g" file', desc: '原地全局替换（先备份 -i.bak）' },
      { term: 'cat a b | wc -l', desc: '合并统计行数' },
      { term: 'xargs -I {} cmd {}', desc: '逐条传参执行' },
      { term: 'journalctl -u nginx -f', desc: '跟踪 systemd 服务日志' }
    ]
  },
  {
    id: 'system',
    title: '系统与进程',
    items: [
      { term: 'ps aux | grep node', desc: '查进程' },
      { term: 'top / htop', desc: '动态资源面板' },
      { term: 'kill -9 <pid>', desc: '强杀进程（先试 -15）' },
      { term: 'df -h / free -h', desc: '磁盘 / 内存' },
      { term: 'ss -tlnp', desc: '监听端口与进程（替代 netstat）' },
      { term: 'systemctl restart nginx', desc: 'restart/stop/status/reload' },
      { term: 'uptime / who', desc: '运行时长 / 在线用户' },
      { term: 'uname -a / lsb_release -a', desc: '内核 / 发行版' },
      { term: 'env | sort', desc: '环境变量排序查看' }
    ]
  },
  {
    id: 'net-perm',
    title: '网络与权限',
    items: [
      { term: 'chmod 755 file', desc: 'rwx 权限（见文件权限计算器工具）' },
      { term: 'chown user:group file', desc: '改归属；-R 递归' },
      { term: 'curl -L -o f.zip <url>', desc: '跟随重定向下载' },
      { term: 'curl -X POST -H "k: v" -d \'{}\' <url>', desc: 'POST JSON（加 Content-Type）' },
      { term: 'wget -c <url>', desc: '断点续传下载' },
      { term: 'ssh -p 2222 user@host', desc: '指定端口登录' },
      { term: 'scp file user@host:/path', desc: '跨机拷贝；-r 目录' },
      { term: 'ping -c 4 host', desc: '连通性（禁 ICMP 时用 curl 判）' },
      { term: 'dig +short example.com', desc: 'DNS 解析' },
      { term: 'tar -czf out.tar.gz dir/', desc: '打包压缩；-xzf 解压' }
    ]
  }
]
