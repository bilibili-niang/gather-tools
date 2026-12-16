// DeckComponent 是纯类型：用 import type 在编译期擦除，避免经 store→canvas 回引包根 lib
// 造成 ESM 循环依赖（压缩后 TDZ，导致整个装修路由 chunk 初始化失败）
import type { DeckComponent } from '../../../../lib'
import { defineDeckComponent } from '../../defineDeckComponent'

export default defineDeckComponent({
  key: 'swiper',
  name: '轮播图',
  version: '0.1.1',
  thumbnail: '',
  images: [],
  type: 'common',
  render: () => import('./render'),
  versionAdapter: (component: DeckComponent) => {
    // console.log('轮播图数据适配：', component)
    component.version = '0.1.1'
    // 0.1.0 -> 0.1.1
    component.config.images = component.config.images.map((item: any) => {
      if (item.image) {
        return item
      }
      return {
        image: item
      }
    })

    return component
  }
})
