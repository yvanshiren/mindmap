<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'

const props = defineProps<{
  open: boolean
  x: number
  y: number
  active: boolean
  loading: boolean
}>()

const emit = defineEmits<{
  'toggle-session': []
  'open-detail': []
  close: []
}>()

const MENU_WIDTH = 176
const MENU_HEIGHT = 92
const VIEWPORT_MARGIN = 8

const menuEl = ref<HTMLElement | null>(null)

const positionStyle = computed(() => {
  const maxLeft = Math.max(VIEWPORT_MARGIN, window.innerWidth - MENU_WIDTH - VIEWPORT_MARGIN)
  const maxTop = Math.max(VIEWPORT_MARGIN, window.innerHeight - MENU_HEIGHT - VIEWPORT_MARGIN)
  return {
    left: `${Math.min(Math.max(VIEWPORT_MARGIN, props.x), maxLeft)}px`,
    top: `${Math.min(Math.max(VIEWPORT_MARGIN, props.y), maxTop)}px`,
  }
})

function items(): HTMLButtonElement[] {
  return Array.from(menuEl.value?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])
}

watch(
  () => props.open,
  async (open) => {
    if (!open) return
    await nextTick()
    items()[0]?.focus()
  },
)

function handleKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.preventDefault()
    emit('close')
    return
  }
  if (event.key === 'Tab') {
    emit('close')
    return
  }

  const entries = items()
  if (entries.length === 0) return
  const current = entries.indexOf(document.activeElement as HTMLButtonElement)

  if (event.key === 'ArrowDown') {
    event.preventDefault()
    entries[(current + 1) % entries.length]?.focus()
  } else if (event.key === 'ArrowUp') {
    event.preventDefault()
    entries[(current - 1 + entries.length) % entries.length]?.focus()
  } else if (event.key === 'Home') {
    event.preventDefault()
    entries[0]?.focus()
  } else if (event.key === 'End') {
    event.preventDefault()
    entries[entries.length - 1]?.focus()
  }
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      ref="menuEl"
      class="node-context-menu"
      role="menu"
      aria-label="任务快捷操作"
      data-testid="node-context-menu"
      :style="positionStyle"
      @keydown="handleKeydown"
      @pointerdown.stop
      @contextmenu.prevent
    >
      <button
        type="button"
        role="menuitem"
        class="menu-item"
        data-testid="node-menu-toggle"
        :disabled="loading"
        @click="emit('toggle-session')"
      >
        {{ active ? '暂停记录' : '开始记录' }}
      </button>
      <button
        type="button"
        role="menuitem"
        class="menu-item"
        data-testid="node-menu-detail"
        @click="emit('open-detail')"
      >
        打开详情
      </button>
    </div>
  </Teleport>
</template>

<style scoped>
.node-context-menu {
  position: fixed;
  z-index: 120;
  min-width: 160px;
  padding: 4px;
  border: 1px solid var(--line, #e5e7eb);
  border-radius: 10px;
  background: var(--surface, #fff);
  box-shadow: 0 12px 30px rgba(16, 24, 40, 0.14);
}

.menu-item {
  width: 100%;
  min-height: 40px;
  display: flex;
  align-items: center;
  padding: 0 12px;
  border: 0;
  border-radius: 7px;
  color: #1f2329;
  background: transparent;
  font-size: 13px;
  font-weight: 550;
  text-align: left;
  cursor: pointer;
}

.menu-item:hover:not(:disabled),
.menu-item:focus-visible {
  color: #1d4ed8;
  background: #eff3f9;
  outline: none;
}

.menu-item:disabled {
  color: #9ca3af;
  cursor: default;
}
</style>
