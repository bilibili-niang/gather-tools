/**
 * 参数卡片组件
 */

import { defineComponent, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useCarStore, useUiStore } from '@/store/car3d'
import { carText } from '@/components/car3d/carText'
import './SpecCard.scss'

export default defineComponent({
  name: 'SpecCard',
  setup() {
    const carStore = useCarStore()
    const uiStore = useUiStore()
    const { t } = useI18n()

    // 展开状态
    const expandedSections = ref<Set<string>>(new Set(['dimensions']))

    // 切换展开
    const toggleSection = (section: string) => {
      if (expandedSections.value.has(section)) {
        expandedSections.value.delete(section)
      } else {
        expandedSections.value.add(section)
      }
    }

    return () => (
      <div class="spec-card">
        <div class="spec-card__header">
          <div class="spec-card__title">{t('car3d.ui.spec.title')}</div>
          <button class="spec-card__close" onClick={uiStore.toggleSpecPanel}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        {carStore.currentCarSpecs && (
          <div class="spec-card__content">
            {/* 尺寸参数 */}
            <div class="spec-card__section">
              <button
                class="spec-card__section-header"
                onClick={() => toggleSection('dimensions')}
              >
                <span>{t('car3d.ui.spec.dimensions')}</span>
                <span class="spec-card__expand-icon">
                  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M6 9l6 6 6-6" />
                  </svg>
                </span>
              </button>
              {expandedSections.value.has('dimensions') && (
                <div class="spec-card__section-content">
                  <div class="spec-card__item">
                    <span class="spec-card__item-label">{t('car3d.ui.spec.lengthWidthHeight')}</span>
                    <span class="spec-card__item-value">
                      {carStore.currentCarSpecs.dimensions.length}×
                      {carStore.currentCarSpecs.dimensions.width}×
                      {carStore.currentCarSpecs.dimensions.height} mm
                    </span>
                  </div>
                  <div class="spec-card__item">
                    <span class="spec-card__item-label">{t('car3d.ui.spec.wheelbase')}</span>
                    <span class="spec-card__item-value">
                      {carStore.currentCarSpecs.dimensions.wheelbase} mm
                    </span>
                  </div>
                  <div class="spec-card__item">
                    <span class="spec-card__item-label">{t('car3d.ui.spec.curbWeight')}</span>
                    <span class="spec-card__item-value">
                      {carStore.currentCarSpecs.dimensions.curbWeight} kg
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* 性能参数 */}
            <div class="spec-card__section">
              <button
                class="spec-card__section-header"
                onClick={() => toggleSection('performance')}
              >
                <span>{t('car3d.ui.spec.performance')}</span>
                <span class="spec-card__expand-icon">
                  {expandedSections.value.has('performance') ? '▼' : '▶'}
                </span>
              </button>
              {expandedSections.value.has('performance') && (
                <div class="spec-card__section-content">
                  <div class="spec-card__item">
                    <span class="spec-card__item-label">{t('car3d.ui.spec.engine')}</span>
                    <span class="spec-card__item-value">
                      {carText(carStore.currentCarSpecs.performance as unknown as Record<string, unknown>, 'engine', t)}
                    </span>
                  </div>
                  <div class="spec-card__item">
                    <span class="spec-card__item-label">{t('car3d.ui.spec.power')}</span>
                    <span class="spec-card__item-value">
                      {carText(carStore.currentCarSpecs.performance as unknown as Record<string, unknown>, 'power', t)}
                    </span>
                  </div>
                  <div class="spec-card__item">
                    <span class="spec-card__item-label">{t('car3d.ui.spec.torque')}</span>
                    <span class="spec-card__item-value">
                      {carText(carStore.currentCarSpecs.performance as unknown as Record<string, unknown>, 'torque', t)}
                    </span>
                  </div>
                  <div class="spec-card__item">
                    <span class="spec-card__item-label">0-100km/h</span>
                    <span class="spec-card__item-value">
                      {carText(carStore.currentCarSpecs.performance as unknown as Record<string, unknown>, 'acceleration', t)}
                    </span>
                  </div>
                  <div class="spec-card__item">
                    <span class="spec-card__item-label">{t('car3d.ui.spec.topSpeed')}</span>
                    <span class="spec-card__item-value">
                      {carText(carStore.currentCarSpecs.performance as unknown as Record<string, unknown>, 'topSpeed', t)}
                    </span>
                  </div>
                  <div class="spec-card__item">
                    <span class="spec-card__item-label">{t('car3d.ui.spec.dragCoefficient')}</span>
                    <span class="spec-card__item-value">
                      Cd {carStore.currentCarSpecs.performance.dragCoefficient}
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* 电池参数（电动车） */}
            {carStore.currentCarSpecs.battery && (
              <div class="spec-card__section">
                <button
                  class="spec-card__section-header"
                  onClick={() => toggleSection('battery')}
                >
                  <span>{t('car3d.ui.spec.battery')}</span>
                  <span class="spec-card__expand-icon">
                    {expandedSections.value.has('battery') ? '▼' : '▶'}
                  </span>
                </button>
                {expandedSections.value.has('battery') && (
                  <div class="spec-card__section-content">
                    <div class="spec-card__item">
                      <span class="spec-card__item-label">{t('car3d.ui.spec.batteryCapacity')}</span>
                      <span class="spec-card__item-value">
                        {carText(carStore.currentCarSpecs.battery as unknown as Record<string, unknown>, 'capacity', t)}
                      </span>
                    </div>
                    <div class="spec-card__item">
                      <span class="spec-card__item-label">{t('car3d.ui.spec.range')}</span>
                      <span class="spec-card__item-value">
                        {carText(carStore.currentCarSpecs.battery as unknown as Record<string, unknown>, 'range', t)}
                      </span>
                    </div>
                    <div class="spec-card__item">
                      <span class="spec-card__item-label">{t('car3d.ui.spec.chargeTime')}</span>
                      <span class="spec-card__item-value">
                        {carText(carStore.currentCarSpecs.battery as unknown as Record<string, unknown>, 'chargeTime', t)}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* 内饰配置 */}
            <div class="spec-card__section">
              <button
                class="spec-card__section-header"
                onClick={() => toggleSection('interior')}
              >
                <span>{t('car3d.ui.spec.interior')}</span>
                <span class="spec-card__expand-icon">
                  {expandedSections.value.has('interior') ? '▼' : '▶'}
                </span>
              </button>
              {expandedSections.value.has('interior') && (
                <div class="spec-card__section-content">
                  <div class="spec-card__item">
                    <span class="spec-card__item-label">{t('car3d.ui.spec.seats')}</span>
                    <span class="spec-card__item-value">
                      {carText(carStore.currentCarSpecs.interior as unknown as Record<string, unknown>, 'seats', t)}
                    </span>
                  </div>
                  <div class="spec-card__item">
                    <span class="spec-card__item-label">{t('car3d.ui.spec.audio')}</span>
                    <span class="spec-card__item-value">
                      {carText(carStore.currentCarSpecs.interior as unknown as Record<string, unknown>, 'audio', t)}
                    </span>
                  </div>
                  <div class="spec-card__item">
                    <span class="spec-card__item-label">{t('car3d.ui.spec.screen')}</span>
                    <span class="spec-card__item-value">
                      {carText(carStore.currentCarSpecs.interior as unknown as Record<string, unknown>, 'screen', t)}
                    </span>
                  </div>
                  <div class="spec-card__item">
                    <span class="spec-card__item-label">{t('car3d.ui.spec.assistant')}</span>
                    <span class="spec-card__item-value">
                      {carText(carStore.currentCarSpecs.interior as unknown as Record<string, unknown>, 'assistant', t)}
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    )
  }
})
