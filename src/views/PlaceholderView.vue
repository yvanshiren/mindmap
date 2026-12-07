<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'

import AppShell from '@/components/layout/AppShell.vue'

const route = useRoute()
const title = computed(() => route.meta.title ?? '任务空间')
const placeholder = computed(() => route.meta.placeholder ?? '内容将在后续阶段实现。')
</script>

<template>
  <AppShell>
    <section class="workspace-page">
      <header class="page-heading">
        <p class="eyebrow">WORKSPACE</p>
        <h1>{{ title }}</h1>
        <p>{{ placeholder }}</p>
      </header>

      <div class="placeholder-surface">
        <div class="surface-grid" aria-hidden="true"></div>
        <div class="surface-content">
          <span class="phase-tag">P3-A · 应用外壳</span>
          <el-empty description="当前页面为占位内容" :image-size="86" />
        </div>
      </div>
    </section>
  </AppShell>
</template>

<style scoped>
.workspace-page {
  max-width: 1120px;
  height: 100%;
  overflow: auto;
  margin: 0 auto;
  padding: 34px clamp(20px, 4vw, 52px);
}

.page-heading {
  margin-bottom: 26px;
}

.eyebrow {
  margin: 0 0 8px;
  color: #2563eb;
  font-size: 11px;
  font-weight: 750;
  letter-spacing: 0.15em;
}

.page-heading h1 {
  margin: 0;
  color: #0f172a;
  font-size: clamp(28px, 4vw, 38px);
  font-weight: 720;
  letter-spacing: -0.04em;
}

.page-heading > p:last-child {
  margin: 10px 0 0;
  color: #64748b;
  font-size: 14px;
  line-height: 1.65;
}

.placeholder-surface {
  position: relative;
  min-height: min(540px, calc(100vh - 220px));
  display: grid;
  place-items: center;
  overflow: hidden;
  border: 1px solid #e4e9f0;
  border-radius: 18px;
  background: #fff;
  box-shadow: 0 14px 40px rgba(15, 23, 42, 0.045);
}

.surface-grid {
  position: absolute;
  inset: 0;
  opacity: 0.55;
  background-image: radial-gradient(#dbe3ec 1px, transparent 1px);
  background-size: 22px 22px;
  mask-image: linear-gradient(to bottom, black, transparent 86%);
}

.surface-content {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 28px;
}

.phase-tag {
  margin-bottom: 8px;
  padding: 5px 9px;
  border: 1px solid #dbeafe;
  border-radius: 999px;
  color: #1d4ed8;
  background: #eff6ff;
  font-size: 11px;
  font-weight: 650;
}
</style>
