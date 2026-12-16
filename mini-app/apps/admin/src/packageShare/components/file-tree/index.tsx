/**
 * FileTree - 小程序版折叠文件树（2026-10-14）
 * 目录展开/收起、文件名 + 大小；纯展示（无播放能力，C 端小程序范围外）
 */
import { defineComponent, PropType, ref } from 'vue'
import { Text, View } from '@tarojs/components'
import { formatBytes, type FileTreeNode } from '../../../api/share'
import './index.scss'

export default defineComponent({
  name: 'ShareFileTree',
  props: {
    node: { type: Object as PropType<FileTreeNode | null>, default: null },
    loading: { type: Boolean, default: false }
  },
  setup(props) {
    /** 展开的目录 path key 集合；首层默认展开 */
    const expanded = ref<Set<string>>(new Set(['0']))

    const toggle = (key: string) => {
      const next = new Set(expanded.value)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      expanded.value = next
    }

    const renderNode = (node: FileTreeNode, key: string, depth: number) => {
      const isDir = node.type === 'dir'
      const hasChildren = isDir && (node.children?.length ?? 0) > 0
      const isOpen = expanded.value.has(key)
      return (
        <View class="share-file-tree__node" key={key}>
          <View
            class="share-file-tree__row"
            style={{ paddingLeft: `${16 + depth * 32}rpx` }}
            onClick={() => hasChildren && toggle(key)}
          >
            <Text class="share-file-tree__icon">{hasChildren ? (isOpen ? '▾' : '▸') : isDir ? '📁' : '📄'}</Text>
            <Text class="share-file-tree__name">{node.name}</Text>
            {!isDir && node.size ? <Text class="share-file-tree__size">{formatBytes(node.size)}</Text> : null}
          </View>
          {hasChildren && isOpen
            ? node.children!.map((child, i) => renderNode(child, `${key}-${i}`, depth + 1))
            : null}
        </View>
      )
    }

    return () => {
      if (props.loading) {
        return <View class="share-file-tree__tip">文件树加载中…</View>
      }
      if (!props.node) {
        return <View class="share-file-tree__tip">暂无文件树</View>
      }
      // 根节点是合成节点（无 fid、单目录包裹），直接渲染其 children
      const roots = props.node.children?.length ? props.node.children : props.node.name ? [props.node] : []
      return <View class="share-file-tree">{roots.map((child, i) => renderNode(child, `0-${i}`, 0))}</View>
    }
  }
})
