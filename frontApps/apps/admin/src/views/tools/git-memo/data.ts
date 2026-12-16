// Git 备忘录数据（E 类内容页，点击条目复制）
import type { MemoSection } from '../components/ContentMemoShell/index'

export const GIT_MEMO: MemoSection[] = [
  {
    id: 'basics',
    title: '基础操作',
    items: [
      { term: 'git init', desc: '初始化仓库' },
      { term: 'git clone <url>', desc: '克隆远程仓库' },
      { term: 'git status', desc: '查看工作区状态' },
      { term: 'git add <file>', desc: '暂存指定文件；git add . 暂存全部' },
      { term: 'git commit -m "msg"', desc: '提交暂存区' },
      { term: 'git diff', desc: '查看未暂存改动；--cached 看已暂存改动' },
      { term: 'git log --oneline --graph', desc: '单行图形化历史' },
      { term: 'git stash', desc: '暂存现场；pop 恢复，list 列出' }
    ]
  },
  {
    id: 'branch',
    title: '分支管理',
    items: [
      { term: 'git branch', desc: '列出分支；-a 含远程' },
      { term: 'git switch -c <branch>', desc: '创建并切换分支（新语法）' },
      { term: 'git merge <branch>', desc: '合并指定分支到当前分支' },
      { term: 'git rebase main', desc: '把当前分支变基到 main' },
      { term: 'git branch -d <branch>', desc: '删除已合并分支；-D 强删' },
      { term: 'git cherry-pick <commit>', desc: '摘取指定提交到当前分支' }
    ]
  },
  {
    id: 'remote',
    title: '远程协作',
    items: [
      { term: 'git remote -v', desc: '查看远程地址' },
      { term: 'git fetch --all', desc: '拉取全部远程引用（不动工作区）' },
      { term: 'git pull --rebase', desc: '拉取并变基（避免多余合并提交）' },
      { term: 'git push origin <branch>', desc: '推送分支；-u 设默认上游' },
      { term: 'git push --force-with-lease', desc: '安全强推（比 -f 多一层保护）' },
      { term: 'git push origin --delete <branch>', desc: '删除远程分支' }
    ]
  },
  {
    id: 'undo',
    title: '撤销与回退',
    items: [
      { term: 'git restore <file>', desc: '丢弃工作区改动（旧语法 checkout --）' },
      { term: 'git restore --staged <file>', desc: '取消暂存（保留工作区改动）' },
      { term: 'git commit --amend', desc: '修补上一次提交（改信息/补文件）' },
      { term: 'git reset --soft HEAD~1', desc: '回退提交，改动保留在暂存区' },
      { term: 'git reset --hard HEAD~1', desc: '彻底回退（慎用，丢改动）' },
      { term: 'git revert <commit>', desc: '生成反向提交（安全，可推送）' },
      { term: 'git reflog', desc: '引用日志：找回丢失提交的兜底' }
    ]
  },
  {
    id: 'misc',
    title: '常用技巧',
    items: [
      { term: 'git bisect start', desc: '二分定位引入 bug 的提交' },
      { term: 'git blame <file>', desc: '逐行查看最后修改者' },
      { term: 'git tag -a v1.0 -m "release"', desc: '打附注标签；push origin v1.0 推送' },
      { term: 'git worktree add ../hotfix main', desc: '多工作树并行开发' },
      { term: 'git config alias.st status', desc: '设置别名 st' },
      { term: 'git rm -r --cached <dir>', desc: '停止跟踪但保留本地文件' }
    ]
  }
]
