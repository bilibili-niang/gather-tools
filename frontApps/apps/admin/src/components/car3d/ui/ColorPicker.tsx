/**
 * 配色选择器组件
 */

import { defineComponent } from 'vue'
import { useI18n } from 'vue-i18n'
import { useCarStore } from '@/store/car3d'
import { carText } from '@/components/car3d/carText'
import type { CarColor } from '@/types/car3d'
import './ColorPicker.scss'

export default defineComponent({
  name: 'ColorPicker',
  setup() {
    const carStore = useCarStore()
    const { t } = useI18n()

    // 选择颜色
    const selectColor = (color: CarColor) => {
      carStore.selectColor(color)
    }

    return () => (
      <div class="color-picker">
        <div class="color-picker__title">{t('car3d.ui.color.title')}</div>

        {carStore.currentCar && (
          <div class="color-picker__colors">
            {carStore.currentCarColors.map((color) => (
              <button
                key={color.id}
                class={[
                  'color-picker__color',
                  { 'color-picker__color--active': carStore.selectedColor?.id === color.id }
                ]}
                onClick={() => selectColor(color)}
              >
                <div
                  class="color-picker__color-preview"
                  style={{ '--swatch-bg': color.hex }}
                />
                <div class="color-picker__color-info">
                  <div class="color-picker__color-name">{carText(color as unknown as Record<string, unknown>, 'name', t)}</div>
                  <div class="color-picker__color-type">
                    {t('car3d.ui.color.type.' + color.type)}
                  </div>
                </div>
                {color.priceModifier > 0 && (
                  <div class="color-picker__color-price">
                    +¥{color.priceModifier.toLocaleString()}
                  </div>
                )}
              </button>
            ))}
          </div>
        )}

        {carStore.selectedColor && (
          <div class="color-picker__selected">
            <div class="color-picker__selected-label">{t('car3d.ui.color.selected')}</div>
            <div class="color-picker__selected-color">
              <div
                class="color-picker__selected-preview"
                style={{ '--swatch-bg': carStore.selectedColor.hex }}
              />
              <div class="color-picker__selected-name">
                {carText(carStore.selectedColor as unknown as Record<string, unknown>, 'name', t)}
              </div>
            </div>
          </div>
        )}
      </div>
    )
  }
})
