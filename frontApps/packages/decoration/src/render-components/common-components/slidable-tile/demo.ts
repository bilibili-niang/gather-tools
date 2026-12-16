export default {
  autoplayEnable: true,
  autoplay: 3.5,
  list: [
    {
      title: '羽毛球',
      subtitle: '羽跃穿梭',
      icon: {
        width: 480,
        height: 480,
        url: 'http://null-test.oss-cn-hangzhou.aliyuncs.com/upload/693eb0e85460227994b39e6f9935553d.png'
      },
      backgroundColor: '#fff',
      action: null,
      primaryIcon: {
        type: 'replace',
        replacedIcon: {
          width: 1115,
          height: 786,
          url: ''
        },
        size: { width: 110, height: 110 },
        offset: { x: 12, y: 5 }
      },
      primaryContent: {
        type: 'default',
        customImage: null,
        linearGradientEnable: true,
        linearGradient: { deg: 180, from: 'rgba(0, 116, 255, 0.1)', to: '#fff' },
        title: { text: null, color: 'rgba(0, 95, 212, 1)', icon: { url: '', width: 0, height: 0 } },
        subtitle: { text: null, text2: null, color: 'rgba(0, 105, 204, 0.75)' },
        actionEnable: true,
        action: { text: '去订场', arrow: true, color: 'rgba(0, 133, 255, 1)' }
      }
    },
    {
      title: '篮球',
      subtitle: '球场攻坚',
      icon: {
        width: 480,
        height: 480,
        url: 'http://null-test.oss-cn-hangzhou.aliyuncs.com/upload/54873d9772c12847d0e90e9befeb5d51.png'
      },
      backgroundColor: '#fff',
      action: null,
      primaryIcon: {
        type: 'replace',
        replacedIcon: {
          width: 460,
          height: 560,
          url: ''
        },
        size: { width: 80, height: 80 },
        offset: { x: -4, y: 4 }
      },
      primaryContent: {
        type: 'default',
        customImage: null,
        linearGradientEnable: true,
        linearGradient: { deg: 180, from: 'rgba(255, 96, 0, 0.1)', to: '#fff' },
        title: {
          text: '小黑子的篮球',
          color: 'rgba(224, 86, 0, 1)',
          icon: {
            url: '',
            width: 378,
            height: 357
          }
        },
        subtitle: { text: null, text2: '练习时长两年半', color: 'rgba(255, 96, 0, 0.75)' },
        actionEnable: true,
        action: { text: '唱跳Rap', arrow: false, color: 'rgba(255, 96, 0, 1)' }
      }
    }
  ]
}
