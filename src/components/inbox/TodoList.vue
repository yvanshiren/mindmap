<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { computed, onMounted, ref } from 'vue'

import { useInboxStore } from '@/stores/inbox'
import { useUiStore } from '@/stores/ui'
import type { InboxItem } from '@/types/domain'

const inbox = useInboxStore()
const ui = useUiStore()
const convertedOpen = ref(false)

const pending = computed(() => inbox.pendingItems)
const converted = computed(() => inbox.convertedItems)
const someSelected = computed(
  () => inbox.selectedIds.length > 0 && !inbox.allPendingSelected,
)

function formatDateTime(value: string): string {
  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(value))
}

function selectItem(item: InboxItem) {
  inbox.select(item.id)
}

onMounted(async () => {
  try {
    await inbox.load()
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '加载待办失败')
  }
})
</script>

<template>
  <div class="todo-panel" data-testid="todo-panel">
    <div class="todo-toolbar">
      <el-checkbox
        v-if="pending.length > 0"
        :model-value="inbox.allPendingSelected"
        :indeterminate="someSelected"
        data-testid="select-all-todo"
        @change="() => inbox.toggleAllPending()"
      >
        全选
      </el-checkbox>
      <span v-if="inbox.selectedIds.length > 0" class="selected-count">
        {{ inbox.selectedIds.length }} 条已选择
      </span>
      <button
        class="quick-capture"
        type="button"
        data-testid="todo-quick-capture"
        @click="ui.openQuickCapture()"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
        快速收集
      </button>
    </div>

    <div class="todo-scroll">
      <p v-if="inbox.loading && pending.length === 0" class="todo-message">加载中…</p>
      <p v-else-if="pending.length === 0" class="todo-message" data-testid="todo-empty">
        暂无待办
      </p>

      <article
        v-for="item in pending"
        :key="item.id"
        class="todo-row"
        :class="{ active: inbox.selectedId === item.id }"
        role="button"
        tabindex="0"
        :aria-label="item.content"
        data-testid="todo-item"
        @click="selectItem(item)"
        @keydown.enter.prevent="selectItem(item)"
      >
        <span class="todo-check" @click.stop>
          <el-checkbox
            :model-value="inbox.selectedIds.includes(item.id)"
            data-testid="todo-item-checkbox"
            @change="(checked: unknown) => inbox.toggleSelected(item.id, Boolean(checked))"
          />
        </span>
        <div class="todo-main">
          <p class="todo-content" data-testid="todo-item-content">{{ item.content }}</p>
          <span class="todo-time">收集于 {{ formatDateTime(item.createdAt) }}</span>
        </div>
      </article>
    </div>

    <section class="converted-section">
      <button
        class="converted-toggle"
        type="button"
        data-testid="todo-converted-toggle"
        :aria-expanded="convertedOpen"
        @click="convertedOpen = !convertedOpen"
      >
        <span>已转化</span>
        <span class="converted-count" data-testid="todo-converted-count">{{ converted.length }}</span>
        <svg viewBox="0 0 24 24" :class="{ open: convertedOpen }" aria-hidden="true">
          <path d="m8 10 4 4 4-4" />
        </svg>
      </button>

      <div v-if="convertedOpen" class="converted-list" data-testid="todo-converted-list">
        <p v-if="converted.length === 0" class="todo-message">暂无已转化条目</p>
        <article
          v-for="item in converted"
          :key="item.id"
          class="converted-row"
          :class="{ active: inbox.selectedId === item.id }"
          role="button"
          tabindex="0"
          :aria-label="item.content"
          data-testid="todo-converted-item"
          @click="selectItem(item)"
          @keydown.enter.prevent="selectItem(item)"
        >
          <p class="todo-content">{{ item.content }}</p>
          <span class="todo-time">转化于 {{ formatDateTime(item.updatedAt) }}</span>
          <span v-if="item.targetTaskId" class="target-id" :title="item.targetTaskId">
            目标任务：{{ item.targetTaskId }}
          </span>
        </article>
      </div>
    </section>
  </div>
</template>

<style scoped>
.todo-panel {
  min-height: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
}

.todo-toolbar {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 44px;
  padding: 0 10px 0 16px;
  border-bottom: 1px solid var(--line, #e5e7eb);
}

.selected-count {
  min-width: 0;
  flex: 1;
  overflow: hidden;
  color: #6b7280;
  font-size: 10px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.quick-capture {
  min-height: 32px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-left: auto;
  padding: 0 9px;
  border: 0;
  border-radius: 7px;
  color: #1d4ed8;
  background: #edf3ff;
  font-size: 11px;
  font-weight: 650;
  cursor: pointer;
}

.quick-capture:hover {
  background: #dfeafe;
}

.quick-capture svg {
  width: 13px;
  height: 13px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
}

.todo-scroll {
  min-height: 0;
  flex: 1;
  overflow: auto;
  padding: 6px 8px;
}

.todo-message {
  margin: 16px 8px;
  color: #9ca3af;
  font-size: 12px;
  line-height: 1.5;
  text-align: center;
}

.todo-row {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  min-width: 0;
  padding: 8px;
  border-radius: 8px;
  outline: none;
  cursor: pointer;
}

.todo-row:hover,
.todo-row:focus-visible,
.todo-row.active {
  background: #f2f5f9;
}

.todo-row.active {
  box-shadow: inset 2px 0 #2d7ff9;
}

.todo-check {
  flex: 0 0 auto;
  padding-top: 1px;
}

.todo-main {
  min-width: 0;
  flex: 1;
}

.todo-content {
  display: -webkit-box;
  overflow: hidden;
  margin: 0;
  color: #374151;
  font-size: 12px;
  line-height: 1.5;
  overflow-wrap: anywhere;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.todo-row.active .todo-content {
  color: #1d4ed8;
}

.todo-time {
  display: block;
  margin-top: 3px;
  color: #9ca3af;
  font-size: 10px;
}

.converted-section {
  flex: 0 0 auto;
  border-top: 1px solid var(--line, #e5e7eb);
}

.converted-toggle {
  width: 100%;
  min-height: 42px;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0 12px 0 16px;
  border: 0;
  color: #6b7280;
  background: transparent;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.06em;
  cursor: pointer;
}

.converted-toggle:hover {
  background: #f7f8fa;
}

.converted-toggle svg {
  width: 13px;
  height: 13px;
  margin-left: auto;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
  transition: transform 150ms ease;
}

.converted-toggle svg.open {
  transform: rotate(180deg);
}

.converted-count {
  padding: 1px 5px;
  border-radius: 999px;
  color: #6b7280;
  background: #eef0f3;
  font-size: 9px;
  font-weight: 650;
  letter-spacing: 0;
}

.converted-list {
  max-height: min(38vh, 320px);
  overflow: auto;
  padding: 0 8px 8px;
}

.converted-row {
  padding: 8px;
  border-radius: 8px;
  outline: none;
  cursor: pointer;
}

.converted-row:hover,
.converted-row:focus-visible,
.converted-row.active {
  background: #f2f5f9;
}

.converted-row .todo-content {
  color: #4b5563;
}

.target-id {
  display: block;
  margin-top: 3px;
  overflow: hidden;
  color: #9ca3af;
  font-size: 9px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
