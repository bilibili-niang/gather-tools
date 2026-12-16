<template>
  <div class="doodle-test-page">
    <h1 class="page-title">手绘涂鸦风装饰组件测试</h1>

    <div class="test-grid">
      <!-- 胶带测试 -->
      <div class="test-card">
        <DoodleDecorations tape tape-position="top-left" />
        <h3>胶带装饰</h3>
        <p>tape-position="top-left"</p>
      </div>

      <!-- 图钉测试 -->
      <div class="test-card">
        <DoodleDecorations pin pin-position="top-right" />
        <h3>图钉装饰</h3>
        <p>pin-position="top-right"</p>
      </div>

      <!-- 咖啡渍测试 -->
      <div class="test-card">
        <DoodleDecorations coffee coffee-position="bottom-right" />
        <h3>咖啡渍装饰</h3>
        <p>coffee-position="bottom-right"</p>
      </div>

      <!-- 组合测试 -->
      <div class="test-card">
        <DoodleDecorations
          tape
          tape-position="top-left"
          pin
          pin-position="top-right"
          coffee
          coffee-position="bottom-right"
        />
        <h3>组合装饰</h3>
        <p>胶带 + 图钉 + 咖啡渍</p>
      </div>

      <!-- 波浪线测试 -->
      <div class="test-card">
        <h3>波浪线 <DoodleDecorations wavy :wavy-width="80" /></h3>
        <p>文字下方的波浪强调线</p>
      </div>

      <!-- 星星测试 -->
      <div class="test-card star-card">
        <DoodleDecorations star star-position="top-right" :star-size="28" />
        <DoodleDecorations star star-position="bottom-left" :star-size="20" />
        <h3>星星装饰</h3>
        <p>带闪烁动画的点缀星星</p>
      </div>
    </div>

    <div class="animation-test">
      <h2>动画效果测试</h2>
      <div class="anim-buttons">
        <button class="doodle-btn">hover 我看抖动</button>
        <button class="doodle-btn doodle-btn-accent">active 看按压</button>
      </div>
    </div>
  </div>
</template>

<script lang="ts">
export const routeMeta = {
  title: '手绘涂鸦风装饰组件测试',
  hideInMenu: true
}
</script>

<script setup lang="ts">
import { DoodleDecorations } from '@pkg/ui'
</script>

<style scoped lang="scss">
@import './index.scss';
</style>
