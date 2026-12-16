import { defineDeckComponent } from '../../defineDeckComponent'

export default defineDeckComponent({
  key: 'video',
  name: '视频',
  version: '0.1.0',
  thumbnail: '',
  type: 'common',
  render: () => import('./render')
})
