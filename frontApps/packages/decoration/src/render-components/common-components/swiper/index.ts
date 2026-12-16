import { DeckComponent } from '../../../lib'
import { defineDecorationComponent } from '../../defineDecorationComponent'

export default defineDecorationComponent({
  key: 'swiper',
  name: '轮播图',
  version: '0.1.1',
  thumbnail: '',
  images: [],
  type: 'common',
  render: () => import('./render'),
  versionAdapter: (component: DeckComponent) => {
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
