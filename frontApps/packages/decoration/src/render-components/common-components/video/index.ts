import { defineDecorationComponent } from '../../defineDecorationComponent'

export default defineDecorationComponent({
  key: 'video',
  name: '视频',
  version: '0.1.0',
  thumbnail: '',
  type: 'common',
  render: () => import('./render')
})
