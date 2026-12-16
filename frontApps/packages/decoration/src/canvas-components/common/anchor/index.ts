import { defineDeckComponent } from '../../defineDeckComponent'

export default defineDeckComponent({
  key: 'anchor',
  name: '电梯导航',
  version: '0.1.0',
  thumbnail: '',
  images: [],
  type: 'common',
  render: () => import('./render')
})
