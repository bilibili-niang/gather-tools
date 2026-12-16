import './style.scss'
import { Image } from '@tarojs/components'
export default (
  props: {
    primary?: boolean
    white?: boolean
    [key: string]: any
  },
  { attrs }
) => {
  if (props.primary) {
    return (
      <Image
        {...attrs}
        class="c_spin"
        src=""
      />
    )
  }
  if (props.white) {
    return (
      <Image {...attrs} class="c_spin" src="" />
    )
  }
  return (
    <Image
      {...attrs}
      class="c_spin"
      src=""
    />
  )
  // return <div class="c_spin" {...attrs}></div>
}
