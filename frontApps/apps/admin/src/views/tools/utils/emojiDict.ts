// Emoji 字典（W3 emoji-picker）：常用分类精选 + 中文关键词，纯数据
// codePoint 输出用 Array.from 处理代理对

export interface EmojiEntry {
  emoji: string
  name: string
  /** i18n key 数组（消费方用 t() 翻译后搜索） */
  keywordsKeys: string[]
}

export interface EmojiGroup {
  /** i18n key（消费方用 t() 渲染） */
  group: string
  items: EmojiEntry[]
}

export const EMOJI_GROUPS: EmojiGroup[] = [
  {
    group: 'tools.ui.utils.emoji.group.face',
    items: [
      { emoji: '😀', name: 'grinning', keywordsKeys: ['tools.ui.utils.emoji.kw.grinning_0', 'tools.ui.utils.emoji.kw.grinning_1'] },
      { emoji: '😄', name: 'smile', keywordsKeys: ['tools.ui.utils.emoji.kw.smile_2', 'tools.ui.utils.emoji.kw.smile_3'] },
      { emoji: '😁', name: 'grin', keywordsKeys: ['tools.ui.utils.emoji.kw.grin_4'] },
      { emoji: '🤣', name: 'rolling on the floor laughing', keywordsKeys: ['tools.ui.utils.emoji.kw.rolling_on_the_floor_laughing_5'] },
      { emoji: '😂', name: 'joy', keywordsKeys: ['tools.ui.utils.emoji.kw.joy_6', 'tools.ui.utils.emoji.kw.smile_3'] },
      { emoji: '🙂', name: 'slightly smiling', keywordsKeys: ['tools.ui.utils.emoji.kw.slightly_smiling_7'] },
      { emoji: '😉', name: 'wink', keywordsKeys: ['tools.ui.utils.emoji.kw.wink_8'] },
      { emoji: '😊', name: 'blush', keywordsKeys: ['tools.ui.utils.emoji.kw.blush_9', 'tools.ui.utils.emoji.kw.slightly_smiling_7'] },
      { emoji: '😍', name: 'heart eyes', keywordsKeys: ['tools.ui.utils.emoji.kw.heart_eyes_10', 'tools.ui.utils.emoji.kw.heart_eyes_11'] },
      { emoji: '😘', name: 'kissing heart', keywordsKeys: ['tools.ui.utils.emoji.kw.kissing_heart_12'] },
      { emoji: '😜', name: 'winking tongue', keywordsKeys: ['tools.ui.utils.emoji.kw.winking_tongue_13'] },
      { emoji: '🤔', name: 'thinking', keywordsKeys: ['tools.ui.utils.emoji.kw.thinking_14', 'tools.ui.utils.emoji.kw.thinking_15'] },
      { emoji: '🤨', name: 'raised eyebrow', keywordsKeys: ['tools.ui.utils.emoji.kw.raised_eyebrow_16'] },
      { emoji: '😐', name: 'neutral', keywordsKeys: ['tools.ui.utils.emoji.kw.neutral_17'] },
      { emoji: '😴', name: 'sleeping', keywordsKeys: ['tools.ui.utils.emoji.kw.sleeping_18'] },
      { emoji: '😭', name: 'sob', keywordsKeys: ['tools.ui.utils.emoji.kw.sob_19', 'tools.ui.utils.emoji.kw.sob_20'] },
      { emoji: '😡', name: 'rage', keywordsKeys: ['tools.ui.utils.emoji.kw.rage_21', 'tools.ui.utils.emoji.kw.rage_22'] },
      { emoji: '🥳', name: 'partying', keywordsKeys: ['tools.ui.utils.emoji.kw.partying_23', 'tools.ui.utils.emoji.kw.partying_24'] },
      { emoji: '😎', name: 'cool', keywordsKeys: ['tools.ui.utils.emoji.kw.cool_25', 'tools.ui.utils.emoji.kw.cool_26'] },
      { emoji: '🤯', name: 'mind blown', keywordsKeys: ['tools.ui.utils.emoji.kw.mind_blown_27', 'tools.ui.utils.emoji.kw.mind_blown_28'] },
      { emoji: '😷', name: 'mask', keywordsKeys: ['tools.ui.utils.emoji.kw.mask_29', 'tools.ui.utils.emoji.kw.mask_30'] },
      { emoji: '🤒', name: 'thermometer', keywordsKeys: ['tools.ui.utils.emoji.kw.thermometer_31'] },
      { emoji: '🥺', name: 'pleading', keywordsKeys: ['tools.ui.utils.emoji.kw.pleading_32', 'tools.ui.utils.emoji.kw.pleading_33'] },
      { emoji: '😅', name: 'sweat smile', keywordsKeys: ['tools.ui.utils.emoji.kw.sweat_smile_34', 'tools.ui.utils.emoji.kw.sweat_smile_35'] },
      { emoji: '🤐', name: 'zipper mouth', keywordsKeys: ['tools.ui.utils.emoji.kw.zipper_mouth_36', 'tools.ui.utils.emoji.kw.zipper_mouth_37'] },
      { emoji: '🙃', name: 'upside down', keywordsKeys: ['tools.ui.utils.emoji.kw.upside_down_38'] },
      { emoji: '😇', name: 'innocent', keywordsKeys: ['tools.ui.utils.emoji.kw.innocent_39', 'tools.ui.utils.emoji.kw.innocent_40'] },
      { emoji: '🤡', name: 'clown', keywordsKeys: ['tools.ui.utils.emoji.kw.clown_41'] },
      { emoji: '👻', name: 'ghost', keywordsKeys: ['tools.ui.utils.emoji.kw.ghost_42', 'tools.ui.utils.emoji.kw.ghost_43'] },
      { emoji: '💀', name: 'skull', keywordsKeys: ['tools.ui.utils.emoji.kw.skull_44', 'tools.ui.utils.emoji.kw.skull_45'] }
    ]
  },
  {
    group: 'tools.ui.utils.emoji.group.people',
    items: [
      { emoji: '👍', name: 'thumbs up', keywordsKeys: ['tools.ui.utils.emoji.kw.thumbs_up_46', 'tools.ui.utils.emoji.kw.thumbs_up_47'] },
      { emoji: '👎', name: 'thumbs down', keywordsKeys: ['tools.ui.utils.emoji.kw.thumbs_down_48', 'tools.ui.utils.emoji.kw.thumbs_down_49'] },
      { emoji: '👌', name: 'ok', keywordsKeys: ['tools.ui.utils.emoji.kw.thumbs_up_47', 'tools.ui.utils.emoji.kw.ok_50'] },
      { emoji: '✌️', name: 'victory', keywordsKeys: ['tools.ui.utils.emoji.kw.victory_51', 'tools.ui.utils.emoji.kw.victory_52'] },
      { emoji: '🤞', name: 'crossed fingers', keywordsKeys: ['tools.ui.utils.emoji.kw.crossed_fingers_53', 'tools.ui.utils.emoji.kw.crossed_fingers_54'] },
      { emoji: '🤝', name: 'handshake', keywordsKeys: ['tools.ui.utils.emoji.kw.handshake_55', 'tools.ui.utils.emoji.kw.handshake_56'] },
      { emoji: '🙏', name: 'folded hands', keywordsKeys: ['tools.ui.utils.emoji.kw.folded_hands_57', 'tools.ui.utils.emoji.kw.folded_hands_58'] },
      { emoji: '👏', name: 'clap', keywordsKeys: ['tools.ui.utils.emoji.kw.clap_59'] },
      { emoji: '💪', name: 'muscle', keywordsKeys: ['tools.ui.utils.emoji.kw.muscle_60', 'tools.ui.utils.emoji.kw.muscle_61'] },
      { emoji: '🫶', name: 'heart hands', keywordsKeys: ['tools.ui.utils.emoji.kw.heart_hands_62'] },
      { emoji: '👋', name: 'wave', keywordsKeys: ['tools.ui.utils.emoji.kw.wave_63', 'tools.ui.utils.emoji.kw.wave_64'] },
      { emoji: '🤙', name: 'call me', keywordsKeys: ['tools.ui.utils.emoji.kw.call_me_65'] },
      { emoji: '✍️', name: 'writing', keywordsKeys: ['tools.ui.utils.emoji.kw.writing_66'] },
      { emoji: '👨‍💻', name: 'technologist', keywordsKeys: ['tools.ui.utils.emoji.kw.technologist_67', 'tools.ui.utils.emoji.kw.technologist_68'] },
      { emoji: '👩‍💻', name: 'woman technologist', keywordsKeys: ['tools.ui.utils.emoji.kw.woman_technologist_69'] },
      { emoji: '🧑‍🎓', name: 'student', keywordsKeys: ['tools.ui.utils.emoji.kw.student_70'] },
      { emoji: '👨‍🏫', name: 'teacher', keywordsKeys: ['tools.ui.utils.emoji.kw.teacher_71'] },
      { emoji: '🧑‍⚕️', name: 'health worker', keywordsKeys: ['tools.ui.utils.emoji.kw.health_worker_72'] },
      { emoji: '🏃', name: 'running', keywordsKeys: ['tools.ui.utils.emoji.kw.running_73', 'tools.ui.utils.emoji.kw.running_74'] },
      { emoji: '🧘', name: 'lotus', keywordsKeys: ['tools.ui.utils.emoji.kw.lotus_75', 'tools.ui.utils.emoji.kw.lotus_76'] }
    ]
  },
  {
    group: 'tools.ui.utils.emoji.group.nature',
    items: [
      { emoji: '🐶', name: 'dog', keywordsKeys: ['tools.ui.utils.emoji.kw.dog_77', 'tools.ui.utils.emoji.kw.dog_78'] },
      { emoji: '🐱', name: 'cat', keywordsKeys: ['tools.ui.utils.emoji.kw.cat_79', 'tools.ui.utils.emoji.kw.cat_80'] },
      { emoji: '🐭', name: 'mouse', keywordsKeys: ['tools.ui.utils.emoji.kw.mouse_81'] },
      { emoji: '🐹', name: 'hamster', keywordsKeys: ['tools.ui.utils.emoji.kw.hamster_82'] },
      { emoji: '🐰', name: 'rabbit', keywordsKeys: ['tools.ui.utils.emoji.kw.rabbit_83'] },
      { emoji: '🦊', name: 'fox', keywordsKeys: ['tools.ui.utils.emoji.kw.fox_84'] },
      { emoji: '🐻', name: 'bear', keywordsKeys: ['tools.ui.utils.emoji.kw.bear_85'] },
      { emoji: '🐼', name: 'panda', keywordsKeys: ['tools.ui.utils.emoji.kw.panda_86'] },
      { emoji: '🐨', name: 'koala', keywordsKeys: ['tools.ui.utils.emoji.kw.koala_87'] },
      { emoji: '🐯', name: 'tiger', keywordsKeys: ['tools.ui.utils.emoji.kw.tiger_88'] },
      { emoji: '🦁', name: 'lion', keywordsKeys: ['tools.ui.utils.emoji.kw.lion_89'] },
      { emoji: '🐮', name: 'cow', keywordsKeys: ['tools.ui.utils.emoji.kw.cow_90'] },
      { emoji: '🐷', name: 'pig', keywordsKeys: ['tools.ui.utils.emoji.kw.pig_91'] },
      { emoji: '🐸', name: 'frog', keywordsKeys: ['tools.ui.utils.emoji.kw.frog_92'] },
      { emoji: '🐵', name: 'monkey', keywordsKeys: ['tools.ui.utils.emoji.kw.monkey_93'] },
      { emoji: '🌈', name: 'rainbow', keywordsKeys: ['tools.ui.utils.emoji.kw.rainbow_94'] },
      { emoji: '☀️', name: 'sun', keywordsKeys: ['tools.ui.utils.emoji.kw.sun_95', 'tools.ui.utils.emoji.kw.sun_96'] },
      { emoji: '🌙', name: 'moon', keywordsKeys: ['tools.ui.utils.emoji.kw.moon_97'] },
      { emoji: '⭐', name: 'star', keywordsKeys: ['tools.ui.utils.emoji.kw.star_98'] },
      { emoji: '⚡', name: 'zap', keywordsKeys: ['tools.ui.utils.emoji.kw.zap_99', 'tools.ui.utils.emoji.kw.zap_100'] },
      { emoji: '🔥', name: 'fire', keywordsKeys: ['tools.ui.utils.emoji.kw.fire_101', 'tools.ui.utils.emoji.kw.fire_102'] },
      { emoji: '💧', name: 'drop', keywordsKeys: ['tools.ui.utils.emoji.kw.drop_103'] },
      { emoji: '🌸', name: 'cherry blossom', keywordsKeys: ['tools.ui.utils.emoji.kw.cherry_blossom_104', 'tools.ui.utils.emoji.kw.cherry_blossom_105'] },
      { emoji: '🌻', name: 'sunflower', keywordsKeys: ['tools.ui.utils.emoji.kw.sunflower_106'] },
      { emoji: '🍀', name: 'clover', keywordsKeys: ['tools.ui.utils.emoji.kw.clover_107', 'tools.ui.utils.emoji.kw.clover_108'] },
      { emoji: '🌍', name: 'earth', keywordsKeys: ['tools.ui.utils.emoji.kw.earth_109', 'tools.ui.utils.emoji.kw.earth_110'] }
    ]
  },
  {
    group: 'tools.ui.utils.emoji.group.food',
    items: [
      { emoji: '🍎', name: 'apple', keywordsKeys: ['tools.ui.utils.emoji.kw.apple_111'] },
      { emoji: '🍌', name: 'banana', keywordsKeys: ['tools.ui.utils.emoji.kw.banana_112'] },
      { emoji: '🍇', name: 'grapes', keywordsKeys: ['tools.ui.utils.emoji.kw.grapes_113'] },
      { emoji: '🍉', name: 'watermelon', keywordsKeys: ['tools.ui.utils.emoji.kw.watermelon_114'] },
      { emoji: '🍊', name: 'tangerine', keywordsKeys: ['tools.ui.utils.emoji.kw.tangerine_115'] },
      { emoji: '🍓', name: 'strawberry', keywordsKeys: ['tools.ui.utils.emoji.kw.strawberry_116'] },
      { emoji: '🥑', name: 'avocado', keywordsKeys: ['tools.ui.utils.emoji.kw.avocado_117'] },
      { emoji: '🍔', name: 'burger', keywordsKeys: ['tools.ui.utils.emoji.kw.burger_118'] },
      { emoji: '🍟', name: 'fries', keywordsKeys: ['tools.ui.utils.emoji.kw.fries_119'] },
      { emoji: '🍕', name: 'pizza', keywordsKeys: ['tools.ui.utils.emoji.kw.pizza_120'] },
      { emoji: '🍜', name: 'noodles', keywordsKeys: ['tools.ui.utils.emoji.kw.noodles_121', 'tools.ui.utils.emoji.kw.noodles_122'] },
      { emoji: '🍣', name: 'sushi', keywordsKeys: ['tools.ui.utils.emoji.kw.sushi_123'] },
      { emoji: '🍱', name: 'bento', keywordsKeys: ['tools.ui.utils.emoji.kw.bento_124'] },
      { emoji: '🍚', name: 'rice', keywordsKeys: ['tools.ui.utils.emoji.kw.rice_125'] },
      { emoji: '🥟', name: 'dumpling', keywordsKeys: ['tools.ui.utils.emoji.kw.dumpling_126'] },
      { emoji: '☕', name: 'coffee', keywordsKeys: ['tools.ui.utils.emoji.kw.coffee_127'] },
      { emoji: '🍵', name: 'tea', keywordsKeys: ['tools.ui.utils.emoji.kw.tea_128'] },
      { emoji: '🍺', name: 'beer', keywordsKeys: ['tools.ui.utils.emoji.kw.beer_129'] },
      { emoji: '🧋', name: 'bubble tea', keywordsKeys: ['tools.ui.utils.emoji.kw.bubble_tea_130'] },
      { emoji: '🎂', name: 'cake', keywordsKeys: ['tools.ui.utils.emoji.kw.cake_131', 'tools.ui.utils.emoji.kw.cake_132'] }
    ]
  },
  {
    group: 'tools.ui.utils.emoji.group.activity',
    items: [
      { emoji: '⚽', name: 'soccer', keywordsKeys: ['tools.ui.utils.emoji.kw.soccer_133'] },
      { emoji: '🏀', name: 'basketball', keywordsKeys: ['tools.ui.utils.emoji.kw.basketball_134'] },
      { emoji: '🎮', name: 'game controller', keywordsKeys: ['tools.ui.utils.emoji.kw.game_controller_135', 'tools.ui.utils.emoji.kw.game_controller_136'] },
      { emoji: '🎲', name: 'dice', keywordsKeys: ['tools.ui.utils.emoji.kw.dice_137'] },
      { emoji: '🎯', name: 'dart', keywordsKeys: ['tools.ui.utils.emoji.kw.dart_138', 'tools.ui.utils.emoji.kw.dart_139'] },
      { emoji: '🎸', name: 'guitar', keywordsKeys: ['tools.ui.utils.emoji.kw.guitar_140'] },
      { emoji: '📚', name: 'books', keywordsKeys: ['tools.ui.utils.emoji.kw.books_141', 'tools.ui.utils.emoji.kw.books_142'] },
      { emoji: '✏️', name: 'pencil', keywordsKeys: ['tools.ui.utils.emoji.kw.pencil_143', 'tools.ui.utils.emoji.kw.writing_66'] },
      { emoji: '💻', name: 'laptop', keywordsKeys: ['tools.ui.utils.emoji.kw.laptop_144', 'tools.ui.utils.emoji.kw.laptop_145'] },
      { emoji: '🖥️', name: 'desktop', keywordsKeys: ['tools.ui.utils.emoji.kw.desktop_146', 'tools.ui.utils.emoji.kw.desktop_147'] },
      { emoji: '📱', name: 'phone', keywordsKeys: ['tools.ui.utils.emoji.kw.phone_148'] },
      { emoji: '⌨️', name: 'keyboard', keywordsKeys: ['tools.ui.utils.emoji.kw.keyboard_149'] },
      { emoji: '🖱️', name: 'mouse device', keywordsKeys: ['tools.ui.utils.emoji.kw.mouse_device_150'] },
      { emoji: '💡', name: 'bulb', keywordsKeys: ['tools.ui.utils.emoji.kw.bulb_151', 'tools.ui.utils.emoji.kw.bulb_152'] },
      { emoji: '🔒', name: 'lock', keywordsKeys: ['tools.ui.utils.emoji.kw.lock_153', 'tools.ui.utils.emoji.kw.lock_154'] },
      { emoji: '🔑', name: 'key', keywordsKeys: ['tools.ui.utils.emoji.kw.key_155'] },
      { emoji: '🛠️', name: 'tools', keywordsKeys: ['tools.ui.utils.emoji.kw.tools_156', 'tools.ui.utils.emoji.kw.tools_157'] },
      { emoji: '📦', name: 'package', keywordsKeys: ['tools.ui.utils.emoji.kw.package_158', 'tools.ui.utils.emoji.kw.package_159'] },
      { emoji: '💰', name: 'money bag', keywordsKeys: ['tools.ui.utils.emoji.kw.money_bag_160'] },
      { emoji: '🎁', name: 'gift', keywordsKeys: ['tools.ui.utils.emoji.kw.gift_161'] },
      { emoji: '🎉', name: 'tada', keywordsKeys: ['tools.ui.utils.emoji.kw.partying_23', 'tools.ui.utils.emoji.kw.partying_24'] },
      { emoji: '🚀', name: 'rocket', keywordsKeys: ['tools.ui.utils.emoji.kw.rocket_162', 'tools.ui.utils.emoji.kw.rocket_163'] }
    ]
  },
  {
    group: 'tools.ui.utils.emoji.group.symbol',
    items: [
      { emoji: '❤️', name: 'red heart', keywordsKeys: ['tools.ui.utils.emoji.kw.red_heart_164', 'tools.ui.utils.emoji.kw.red_heart_165'] },
      { emoji: '🧡', name: 'orange heart', keywordsKeys: ['tools.ui.utils.emoji.kw.orange_heart_166'] },
      { emoji: '💙', name: 'blue heart', keywordsKeys: ['tools.ui.utils.emoji.kw.blue_heart_167'] },
      { emoji: '💚', name: 'green heart', keywordsKeys: ['tools.ui.utils.emoji.kw.green_heart_168'] },
      { emoji: '💜', name: 'purple heart', keywordsKeys: ['tools.ui.utils.emoji.kw.purple_heart_169'] },
      { emoji: '🖤', name: 'black heart', keywordsKeys: ['tools.ui.utils.emoji.kw.black_heart_170'] },
      { emoji: '💯', name: 'hundred', keywordsKeys: ['tools.ui.utils.emoji.kw.hundred_171', 'tools.ui.utils.emoji.kw.hundred_172'] },
      { emoji: '✅', name: 'check', keywordsKeys: ['tools.ui.utils.emoji.kw.check_173', 'tools.ui.utils.emoji.kw.check_174'] },
      { emoji: '❌', name: 'cross', keywordsKeys: ['tools.ui.utils.emoji.kw.cross_175', 'tools.ui.utils.emoji.kw.cross_176'] },
      { emoji: '⚠️', name: 'warning', keywordsKeys: ['tools.ui.utils.emoji.kw.warning_177', 'tools.ui.utils.emoji.kw.warning_178'] },
      { emoji: '♻️', name: 'recycle', keywordsKeys: ['tools.ui.utils.emoji.kw.recycle_179', 'tools.ui.utils.emoji.kw.recycle_180'] },
      { emoji: '🔴', name: 'red circle', keywordsKeys: ['tools.ui.utils.emoji.kw.red_circle_181'] },
      { emoji: '🟢', name: 'green circle', keywordsKeys: ['tools.ui.utils.emoji.kw.green_circle_182'] },
      { emoji: '⏰', name: 'alarm clock', keywordsKeys: ['tools.ui.utils.emoji.kw.alarm_clock_183', 'tools.ui.utils.emoji.kw.alarm_clock_184'] },
      { emoji: '📅', name: 'calendar', keywordsKeys: ['tools.ui.utils.emoji.kw.calendar_185', 'tools.ui.utils.emoji.kw.calendar_186'] },
      { emoji: '🔎', name: 'search', keywordsKeys: ['tools.ui.utils.emoji.kw.search_187', 'tools.ui.utils.emoji.kw.search_188'] },
      { emoji: '📌', name: 'pin', keywordsKeys: ['tools.ui.utils.emoji.kw.pin_189', 'tools.ui.utils.emoji.kw.pin_190'] },
      { emoji: '🔗', name: 'link', keywordsKeys: ['tools.ui.utils.emoji.kw.link_191'] }
    ]
  }
]

/** 取 emoji 的码点串（如 U+1F600）与 UTF-16 代理对（如 😀） */
export function emojiCodePoints(emoji: string): { codePoints: string; surrogate: string } {
  const codePoints = [...emoji]
    .map((ch) => `U+${ch.codePointAt(0)?.toString(16).toUpperCase()}`)
    .join(' ')
  const surrogate = [...emoji]
    .map((ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`)
    .join('')
  return { codePoints, surrogate }
}
