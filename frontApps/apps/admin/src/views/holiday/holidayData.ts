// 节日文案数据（页面私有）：七节日故事表 + 未收录节日兜底

interface HolidayStory {
  summary: string
  content: string
  /** i18n key（AK 批并列）：中文 summary/content 保留作数据与兜底 */
  summaryKey: string
  contentKey: string
}

const HOLIDAY_STORIES: Record<string, HolidayStory> = {
  元旦: {
    summary: '新年的第一天，寄托着辞旧迎新的愿望。',
    content: '“元旦”意为一年之始。中国古代曾以不同历法的岁首为元旦，辛亥革命后逐渐将公历一月一日定为元旦。如今人们用新年祝福、家庭团聚和新的计划，为一年写下开篇。',
    summaryKey: 'holiday.story.newYear.summary',
    contentKey: 'holiday.story.newYear.content'
  },
  春节: {
    summary: '从年兽传说到守岁团圆，春节是最隆重的传统节日。',
    content: '春节源自上古岁首祈年祭祀，经过长期演变形成贴春联、放鞭炮、拜年、守岁等习俗。“年”的传说讲的是人们用红色、火光和响声驱赶凶猛的年兽，后来这些习俗都变成了迎祥纳福的象征。',
    summaryKey: 'holiday.story.spring.summary',
    contentKey: 'holiday.story.spring.content'
  },
  清明节: {
    summary: '清明既是踏青时节，也是慎终追远的日子。',
    content: '清明节由古代寒食节、上巳节等节俗融合而来。相传晋文公悼念介子推，形成了寒食禁火的故事；唐宋以后，扫墓祭祖与春日踏青逐渐成为清明最重要的两种文化表达。',
    summaryKey: 'holiday.story.qingming.summary',
    contentKey: 'holiday.story.qingming.content'
  },
  劳动节: {
    summary: '五月的节日，向每一份认真工作与创造致意。',
    content: '五一国际劳动节源于十九世纪工人争取合理劳动时间的运动。1889年，第二国际在巴黎通过决议，将五月一日定为国际劳动者的节日，后来成为全世界劳动者共同的纪念日。',
    summaryKey: 'holiday.story.labor.summary',
    contentKey: 'holiday.story.labor.content'
  },
  端午节: {
    summary: '艾草、粽香与龙舟，构成了端午的夏日记忆。',
    content: '端午节有驱瘟避邪、祈求安康的古老内涵。民间最广为流传的故事是屈原投江后，人们划船寻找并投粽子保护他的遗体，于是形成了赛龙舟、包粽子、佩香囊等习俗。',
    summaryKey: 'holiday.story.dragonBoat.summary',
    contentKey: 'holiday.story.dragonBoat.content'
  },
  中秋节: {
    summary: '月圆之夜，人们借一轮明月寄托思念。',
    content: '中秋节起源于古代秋夕祭月，唐宋以后逐渐成为赏月、团圆的节日。嫦娥奔月的神话、月饼和桂花酒等意象，让中秋一直保留着浪漫而温柔的文化气质。',
    summaryKey: 'holiday.story.midAutumn.summary',
    contentKey: 'holiday.story.midAutumn.content'
  },
  国庆节: {
    summary: '举国同庆的日子，也是一段共同记忆的坐标。',
    content: '1949年10月1日，中华人民共和国中央人民政府成立并举行开国大典。后来每年十月一日成为国庆节，人们通过升旗、庆典、旅行和团聚，共同庆祝国家的发展与繁荣。',
    summaryKey: 'holiday.story.nationalDay.summary',
    contentKey: 'holiday.story.nationalDay.content'
  }
}

const FALLBACK_STORY: HolidayStory = {
  summary: '一个与季节、民俗和生活相伴的传统节日。',
  content: '这一天承载着人们对团聚、安康与美好生活的祝愿。不同地区会发展出各具特色的庆祝方式，也让节日文化在日常生活中持续流传。',
  summaryKey: 'holiday.story.fallback.summary',
  contentKey: 'holiday.story.fallback.content'
}

export function getHolidayStory(name: string): HolidayStory {
  return HOLIDAY_STORIES[name] || FALLBACK_STORY
}

/**
 * 节日故事展示文本（AK 批）：优先经 t 解析并列 key，缺省回退中文字段。
 * 组件 setup 内调用传入 useI18n().t；模块级/纯函数传 bridgeT。
 */
export const getHolidayStoryText = (
  name: string,
  t: (key: string) => string,
): { summary: string; content: string } => {
  const story = getHolidayStory(name)
  return {
    summary: story.summaryKey ? t(story.summaryKey) : story.summary,
    content: story.contentKey ? t(story.contentKey) : story.content
  }
}
