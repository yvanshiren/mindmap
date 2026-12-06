<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'

import { useInboxStore } from '@/stores/inbox'
import { useUiStore } from '@/stores/ui'

const ui = useUiStore()
const inbox = useInboxStore()
const draft = ref('')
const capturing = ref(false)
const errorMessage = ref('')
const inputRef = ref<{ focus: () => void } | null>(null)
let focusTimer: ReturnType<typeof setTimeout> | null = null

function clearFocusTimer() {
  if (focusTimer) {
    clearTimeout(focusTimer)
    focusTimer = null
  }
}

function focusInput() {
  void nextTick(() => {
    if (!ui.quickCaptureOpen) {
      return
    }
    clearFocusTimer()
    focusTimer = setTimeout(() => {
      focusTimer = null
      inputRef.value?.focus()
    }, 80)
  })
}

function close() {
  if (!capturing.value) {
    ui.closeQuickCapture()
  }
}

async function submit() {
  const content = draft.value.trim()
  if (!content || capturing.value) {
    return
  }

  capturing.value = true
  errorMessage.value = ''
  try {
    await inbox.capture(content)
    draft.value = ''
    ElMessage.success('已收集')
    focusInput()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '收集失败，请稍后重试'
    ElMessage.error(errorMessage.value)
  } finally {
    capturing.value = false
  }
}

watch(
  () => ui.quickCaptureOpen,
  (open) => {
    if (open) {
      errorMessage.value = ''
      focusInput()
    } else if (!capturing.value) {
      clearFocusTimer()
      draft.value = ''
      errorMessage.value = ''
    }
  },
  { immediate: true },
)

onBeforeUnmount(clearFocusTimer)
</script>

<template>
  <el-dialog
    v-model="ui.quickCaptureOpen"
    title="快速收集"
    width="460px"
    data-testid="quick-capture-dialog"
    :close-on-click-modal="!capturing"
    :close-on-press-escape="!capturing"
    @opened="focusInput"
  >
    <p class="capture-hint">先记下来，稍后在收件箱整理到任务树。</p>
    <el-alert
      v-if="errorMessage"
      type="error"
      :closable="false"
      :title="errorMessage"
      class="capture-error"
    />
    <el-input
      ref="inputRef"
      v-model="draft"
      type="textarea"
      :autosize="{ minRows: 4, maxRows: 8 }"
      maxlength="1000"
      show-word-limit
      placeholder="记录一个想法…"
      data-testid="quick-capture-input"
      @keydown.enter.exact.prevent="submit"
      @keydown.esc.prevent="close"
    />
    <template #footer>
      <el-button :disabled="capturing" @click="close">取消</el-button>
      <el-button type="primary" :loading="capturing" @click="submit">收集</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.capture-hint {
  margin: 0 0 12px;
  color: #64748b;
  font-size: 12px;
}

.capture-error {
  margin-bottom: 12px;
}
</style>
