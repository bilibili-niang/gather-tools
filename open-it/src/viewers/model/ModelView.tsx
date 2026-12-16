/**
 * 三维模型查看器（功能矩阵扩展：glb/gltf/stl/obj）：three.js WebGL 渲染
 * 动态 import 独立 chunk（shiki 主题先例，首屏不载 three）；数据通路
 * fetch(convertFileSrc) → ArrayBuffer → Loader.parse，零新增 IPC。
 * 其余 3D 扩展名（fbx/blend/step 等）由 registry 静态路由 hex 兜底（铁律 3）。
 */
import { computed, defineComponent, onBeforeUnmount, onMounted, ref, watch, type PropType } from 'vue'
import { convertFileSrc } from '@tauri-apps/api/core'
import ViewerToolbar from '@/app/ViewerToolbar/ViewerToolbar'
import type { ViewerAction } from '@/app/ViewerToolbar/ViewerToolbar'
import type { Tab } from '@/stores/tabs'
import './ModelView.scss'

/** parse 前置护栏：超限显式报错不静默（需求 §3 包含项） */
const MAX_MODEL_BYTES = 300 * 1024 * 1024

export default defineComponent({
  name: 'ModelView',
  props: { tab: { type: Object as PropType<Tab>, required: true } },
  setup(props) {
    const canvasEl = ref<HTMLCanvasElement | null>(null)
    const containerEl = ref<HTMLElement | null>(null)
    const loading = ref(false)
    const error = ref<string | null>(null)
    const wireframe = ref(false)
    const autoRotate = ref(false)
    const modelStats = ref('')

    // three 运行时句柄（动态 import 后赋值；卸载时全链 dispose 防 GPU 内存泄漏）
    type ThreeModule = typeof import('three')
    type OrbitControlsT = import('three/examples/jsm/controls/OrbitControls.js').OrbitControls
    type RendererT = import('three').WebGLRenderer
    let three: ThreeModule | null = null
    let renderer: RendererT | null = null
    let controls: OrbitControlsT | null = null
    let modelRoot: import('three').Object3D | null = null
    let frame = 0
    let materials: import('three').MeshStandardMaterial[] = []
    let resizeObs: ResizeObserver | null = null
    // 每次加载的代际号：防旧 async parse 回调写入新会话（TextView 竞态 watch 同款模式）
    let loadSeq = 0

    const isDark = computed(() => document.documentElement.dataset.theme === 'dark')

    function toolbarActions(): ViewerAction[] {
      return [
        { id: 'fit', label: '适合视图', title: '重置相机到自动适配位置', onClick: fitView },
        { id: 'wire', label: '线框', title: '线框模式切换', active: wireframe.value, onClick: toggleWireframe },
        {
          id: 'spin',
          label: '自动旋转',
          title: '自动旋转开关',
          active: autoRotate.value,
          onClick: () => {
            autoRotate.value = !autoRotate.value
            if (controls) controls.autoRotate = autoRotate.value
          },
        },
      ]
    }

    /** 遍历模型收集 MeshStandardMaterial（线框切换与 dispose 共用） */
    function collectMaterials(root: import('three').Object3D): import('three').MeshStandardMaterial[] {
      const found: import('three').MeshStandardMaterial[] = []
      root.traverse((obj) => {
        const mesh = obj as import('three').Mesh
        if (mesh.isMesh) {
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
          for (const m of mats) found.push(m as import('three').MeshStandardMaterial)
        }
      })
      return found
    }

    function disposeModel(): void {
      if (!modelRoot || !three) return
      modelRoot.traverse((obj) => {
        const mesh = obj as import('three').Mesh
        if (mesh.isMesh) {
          mesh.geometry?.dispose()
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
          for (const m of mats) {
            const std = m as import('three').MeshStandardMaterial
            std.map?.dispose()
            std.dispose()
          }
        }
      })
      modelRoot = null
      materials = []
    }

    function teardown(): void {
      cancelAnimationFrame(frame)
      resizeObs?.disconnect()
      resizeObs = null
      disposeModel()
      controls?.dispose()
      controls = null
      renderer?.dispose()
      renderer?.forceContextLoss?.()
      renderer = null
    }

    /** 相机适配：按包围盒居中 + 半径定距（打开即看全，需求 §2 目标 1） */
    function fitView(): void {
      if (!three || !modelRoot || !controls) return
      const box = new three.Box3().setFromObject(modelRoot)
      if (box.isEmpty()) return
      const center = box.getCenter(new three.Vector3())
      const radius = Math.max(box.getSize(new three.Vector3()).length() / 2, 0.001)
      controls.target.copy(center)
      const cam = controls.object as import('three').PerspectiveCamera
      cam.position.set(center.x + radius * 1.6, center.y + radius * 1.2, center.z + radius * 1.6)
      cam.near = radius / 100
      cam.far = radius * 100
      cam.updateProjectionMatrix()
      controls.update()
    }

    function applyWireframe(): void {
      for (const m of materials) m.wireframe = wireframe.value
    }

    function toggleWireframe(): void {
      wireframe.value = !wireframe.value
      applyWireframe()
    }

    async function loadModel(): Promise<void> {
      const seq = ++loadSeq
      error.value = null
      loading.value = true
      modelStats.value = ''
      teardown()

      const container = containerEl.value
      if (!container) return

      try {
        // 文件大小前置护栏（fetch 前查 tab 元数据不可靠——会话未带 size，直接 fetch 后查 buffer）
        const res = await fetch(convertFileSrc(props.tab.path))
        const buffer = await res.arrayBuffer()
        if (seq !== loadSeq) return
        if (buffer.byteLength > MAX_MODEL_BYTES) {
          throw new Error(`文件超过 300MB 上限（${Math.round(buffer.byteLength / 1048576)}MB），未解析`)
        }

        three = await import('three')
        const { OrbitControls } = await import('three/examples/jsm/controls/OrbitControls.js')
        if (seq !== loadSeq) return

        // 渲染器：WebGL2 不可用（远程桌面/驱动禁用）显式报错
        renderer = new three.WebGLRenderer({ canvas: canvasEl.value!, antialias: true })
        renderer.setPixelRatio(window.devicePixelRatio)
        const scene = new three.Scene()
        scene.background = new three.Color(isDark.value ? 0x101114 : 0xf7f7f8)
        const camera = new three.PerspectiveCamera(
          60,
          container.clientWidth / Math.max(container.clientHeight, 1),
          0.01,
          1000,
        )

        scene.add(new three.HemisphereLight(0xffffff, 0x444466, 2.2))
        const dir = new three.DirectionalLight(0xffffff, 1.6)
        dir.position.set(3, 5, 4)
        scene.add(dir)

        // 按扩展名分流解析（glb/gltf 容器、stl 二进制、obj 文本）
        const ext = props.tab.path.split('.').pop()?.toLowerCase() ?? ''
        let root: import('three').Object3D
        if (ext === 'glb' || ext === 'gltf') {
          const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js')
          if (seq !== loadSeq) return
          const gltf = await new Promise<import('three').Object3D>((resolve, reject) => {
            new GLTFLoader().parse(
              buffer,
              '',
              (g) => resolve(g.scene),
              (e) => reject(e instanceof Error ? e : new Error(String(e))),
            )
          })
          root = gltf
        } else if (ext === 'stl') {
          const { STLLoader } = await import('three/examples/jsm/loaders/STLLoader.js')
          if (seq !== loadSeq) return
          const geo = new STLLoader().parse(buffer)
          geo.computeVertexNormals()
          root = new three.Mesh(geo, new three.MeshStandardMaterial({ color: 0x9aa7ff }))
        } else {
          // obj 是文本格式
          const { OBJLoader } = await import('three/examples/jsm/loaders/OBJLoader.js')
          if (seq !== loadSeq) return
          root = new OBJLoader().parse(new TextDecoder().decode(buffer))
        }

        modelRoot = root
        materials = collectMaterials(root)
        scene.add(root)

        const verts = { count: 0 }
        root.traverse((obj) => {
          const mesh = obj as import('three').Mesh
          if (mesh.isMesh) verts.count += mesh.geometry.getAttribute('position')?.count ?? 0
        })
        // 体积自适应单位：小于 1KB 显式出 B，避免小样本显示成「0KB」
        const sizeText =
          buffer.byteLength < 1024 ? `${buffer.byteLength}B` : `${Math.round(buffer.byteLength / 1024)}KB`
        modelStats.value = `${verts.count.toLocaleString()} 顶点 · ${sizeText}`

        controls = new OrbitControls(camera, canvasEl.value!)
        controls.autoRotate = autoRotate.value
        controls.enableDamping = true
        fitView()

        resizeObs = new ResizeObserver(() => {
          if (!renderer || !container) return
          renderer.setSize(container.clientWidth, container.clientHeight)
          camera.aspect = container.clientWidth / Math.max(container.clientHeight, 1)
          camera.updateProjectionMatrix()
        })
        resizeObs.observe(container)
        renderer.setSize(container.clientWidth, container.clientHeight)

        const tick = (): void => {
          frame = requestAnimationFrame(tick)
          controls?.update()
          renderer?.render(scene, camera)
        }
        tick()
      } catch (e: unknown) {
        if (seq !== loadSeq) return
        const msg = e instanceof Error ? e.message : String(e)
        // gltf 拆分文件引用外部 bin/贴图：parse 阶段就缺资源，提示改用 glb（需求 §8 边界）
        error.value = /Could not load|Failed to load|not found/i.test(msg)
          ? '模型解析失败（gltf 引用了外部 bin/贴图？建议使用 glb 单文件格式）'
          : `模型解析失败：${msg}`
        teardown()
      } finally {
        if (seq === loadSeq) loading.value = false
      }
    }

    async function openWithSystem(): Promise<void> {
      const { open } = await import('@tauri-apps/plugin-opener')
      await open(props.tab.path)
    }

    onMounted(() => {
      void loadModel()
    })
    onBeforeUnmount(() => {
      loadSeq++
      teardown()
    })

    watch(
      () => props.tab.path,
      () => void loadModel(),
    )

    return () => (
      <div class="model-view">
        <ViewerToolbar actions={toolbarActions()} />
        {modelStats.value && <p class="model-stats">{modelStats.value}</p>}
        {error.value && (
          <p class="model-error">
            {error.value}
            <button class="model-open-system" onClick={() => void openWithSystem()}>
              用系统程序打开
            </button>
          </p>
        )}
        <div ref={containerEl} class="model-stage">
          <canvas ref={canvasEl} class="model-canvas" />
          {loading.value && <p class="model-loading">解析中…</p>}
        </div>
      </div>
    )
  },
})
