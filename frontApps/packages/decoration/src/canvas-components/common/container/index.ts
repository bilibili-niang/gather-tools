import { defineDeckComponent } from '../../defineDeckComponent'

export default defineDeckComponent({
  key: 'container',
  name: '基础容器',
  version: '0.1.0',
  thumbnail: '',
  type: 'common',
  render: () => import('./render'),
  bubbleHidden: true,
  nestRelation: {
    allowedParents: {
      excludes: ['*'],
      includes: []
    },
    allowedChildren: {
      includes: ['*'],
      excludes: []
    }
  }
})
