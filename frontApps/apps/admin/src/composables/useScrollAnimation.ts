import { onMounted, onUnmounted, ref, type Ref } from 'vue'

/**
 * 使用滚动动画的 composable
 * 基于 Intersection Observer 实现元素进入视口时的动画效果
 *
 * @param rootRef 可选的组件根元素，传入后仅在根元素范围内查询 [data-animate]；
 *                不传则保持全局 document 查询（存量调用方未传，行为不变）
 */
export function useScrollAnimation(rootRef?: Ref<HTMLElement | null>) {
  const animatedElements = ref<HTMLElement[]>([])

  // observer 与 rAF 句柄需在卸载时释放，避免路由切换后残留观察
  let observer: IntersectionObserver | null = null
  let rafId: number | null = null

  /**
   * 观察元素进入视口
   */
  const observeElements = () => {
    observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('animate-in')
            observer?.unobserve(entry.target)
          }
        })
      },
      {
        threshold: 0.1,
        rootMargin: '0px 0px -50px 0px'
      }
    )

    const scope: ParentNode = rootRef?.value ?? document
    scope.querySelectorAll('[data-animate]').forEach((el) => {
      observer?.observe(el)
      animatedElements.value.push(el as HTMLElement)
    })
  }

  onMounted(() => {
    rafId = requestAnimationFrame(() => {
      rafId = null
      observeElements()
    })
  })

  onUnmounted(() => {
    if (rafId !== null) {
      cancelAnimationFrame(rafId)
      rafId = null
    }
    observer?.disconnect()
    observer = null
    animatedElements.value = []
  })

  return {
    observeElements
  }
}
