<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { computed, onMounted, ref } from 'vue'

import ConvertDialog from '@/components/inbox/ConvertDialog.vue'
import AppShell from '@/components/layout/AppShell.vue'
import { useInboxStore } from '@/stores/inbox'
import { useMapsStore } from '@/stores/maps'
import { useUiStore } from '@/stores/ui'
import type { InboxItem } from '@/types/domain'

const inbox = useInboxStore()
const maps = useMapsStore()
const ui = useUiStore()

const selectedItem = computed(() => inbox.selectedItem)
const pending = computed(() => inbox.pendingItems)
const converted = computed(() => inbox.convertedItems)
const isPending = computed(() => selectedItem.value?.status === 'pending')

const convertOpen = ref(false)
const convertIds = ref<string[]>([])
const newMapConverting = ref(false)

const editOpen = ref(false)
const editingItem = ref<InboxItem | null>(null)
const editContent = ref('')
const editSaving = ref(false)
const editError = ref('')

const batchLabel = computed(() =>
  inbox.selectedIds.length > 0
    ? `整理所选 (${inbox.selectedIds.length})`
    : '全部转化',
)

onMounted(async () => {
  try {
    if (inbox.items.length === 0 && !inbox.loading) {
      await inbox.load()
    }
    if (maps.list.length === 0 && !maps.loading) {
      await maps.load()
    }
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '加载待办失败')
  }
})

function formatDateTime(value: string): string {
  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(value))
}

function openConvert(ids: string[]) {
  if (ids.length === 0) {
    return
  }
  convertIds.value = ids
  convertOpen.value = true
}

function openBulkConvert() {
  openConvert(
    inbox.selectedIds.length > 0
      ? inbox.selectedIds
      : pending.value.map((item) => item.id),
  )
}

async function convertToNewMap(item: InboxItem) {
  if (newMapConverting.value) {
    return
  }

  newMapConverting.value = true
  try {
    const result = await inbox.convertToNewMap(item.id)
    await maps.load()
    ElMessage.success(`已创建任务空间「${result.map.title}」`)
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '新建任务空间失败')
  } finally {
    newMapConverting.value = false
  }
}

function openEdit(item: InboxItem) {
  editingItem.value = item
  editContent.value = item.content
  editError.value = ''
  editOpen.value = true
}

async function saveEdit() {
  if (!editingItem.value || !editContent.value.trim() || editSaving.value) {
    return
  }

  editSaving.value = true
  editError.value = ''
  try {
    await inbox.update(editingItem.value.id, editContent.value)
    editOpen.value = false
    ElMessage.success('已保存')
  } catch (error) {
    editError.value = error instanceof Error ? error.message : '保存失败，请稍后重试'
    ElMessage.error(editError.value)
  } finally {
    editSaving.value = false
  }
}

async function removeItem(item: InboxItem) {
  try {
    await inbox.remove(item.id)
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '删除失败')
  }
}
</script>

<template>
  <AppShell>
    <section class="todo-page" data-testid="todo-view">
      <header class="todo-heading">
        <div>
          <p class="eyebrow">TODO</p>
          <h1>待办</h1>
          <p>待整理 {{ pending.length }} 条，选择左侧待办查看详情并整理为任务。</p>
        </div>
        <el-button
          type="primary"
          :disabled="pending.length === 0"
          data-testid="open-convert"
          @click="openBulkConvert"
        >
          {{ batchLabel }}
        </el-button>
      </header>

      <div v-if="!selectedItem" class="todo-empty" data-testid="todo-detail-empty">
        <p>从左侧选择一条待办</p>
        <el-button data-testid="todo-empty-capture" @click="ui.openQuickCapture()">
          快速收集
        </el-button>
      </div>

      <article v-else class="todo-detail" data-testid="todo-detail">
        <header class="detail-header">
          <div class="detail-title-row">
            <h2 data-testid="todo-detail-content">{{ selectedItem.content }}</h2>
            <el-tag v-if="selectedItem.status === 'converted'" type="success" effect="light">
              已转化
            </el-tag>
          </div>
          <p v-if="isPending" class="detail-meta">
            收集于 {{ formatDateTime(selectedItem.createdAt) }}
          </p>
          <p v-else class="detail-meta">
            转化于 {{ formatDateTime(selectedItem.updatedAt) }}
          </p>
        </header>

        <template v-if="isPending">
          <div class="detail-actions">
            <el-button data-testid="todo-edit" @click="openEdit(selectedItem)">
              编辑
            </el-button>
            <el-popconfirm
              title="确定删除这条待办？"
              confirm-button-text="删除"
              cancel-button-text="取消"
              @confirm="removeItem(selectedItem)"
            >
              <template #reference>
                <el-button type="danger" plain data-testid="todo-delete">删除</el-button>
              </template>
            </el-popconfirm>
          </div>

          <section class="convert-panel">
            <h3>整理为任务</h3>
            <p>插入已有空间成为子任务，或为这条待办单独新建一个任务空间。</p>
            <div class="convert-actions">
              <el-button
                type="primary"
                data-testid="convert-to-existing"
                @click="openConvert([selectedItem.id])"
              >
                插入现有空间
              </el-button>
              <el-button
                :loading="newMapConverting"
                data-testid="convert-to-new-map"
                @click="convertToNewMap(selectedItem)"
              >
                新建任务空间
              </el-button>
            </div>
          </section>
        </template>

        <section v-else class="converted-panel">
          <h3>已于 {{ formatDateTime(selectedItem.updatedAt) }} 转化</h3>
          <p v-if="selectedItem.targetTaskId" class="target-id">
            目标任务：<code>{{ selectedItem.targetTaskId }}</code>
          </p>
          <p v-else class="target-id">目标任务信息不可用。</p>
          <p class="converted-note">
            已转化 {{ converted.length }} 条。可在工作空间中找到对应的任务空间与任务节点。
          </p>
        </section>
      </article>
    </section>

    <el-dialog v-model="editOpen" title="编辑待办内容" width="440px">
      <el-alert
        v-if="editError"
        type="error"
        :closable="false"
        :title="editError"
        class="edit-error"
      />
      <el-input
        v-model="editContent"
        type="textarea"
        maxlength="1000"
        show-word-limit
        :autosize="{ minRows: 4, maxRows: 8 }"
      />
      <template #footer>
        <el-button :disabled="editSaving" @click="editOpen = false">取消</el-button>
        <el-button type="primary" :loading="editSaving" @click="saveEdit">保存</el-button>
      </template>
    </el-dialog>

    <ConvertDialog v-model:open="convertOpen" :item-ids="convertIds" />
  </AppShell>
</template>

<style scoped>
.todo-page {
  max-width: 980px;
  height: 100%;
  overflow: auto;
  margin: 0 auto;
  padding: 28px clamp(18px, 3.5vw, 40px);
}

.todo-heading {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 20px;
  margin-bottom: 22px;
}

.eyebrow {
  margin: 0 0 7px;
  color: #2563eb;
  font-size: 10px;
  font-weight: 750;
  letter-spacing: 0.15em;
}

.todo-heading h1 {
  margin: 0;
  color: #0f172a;
  font-size: 32px;
  font-weight: 720;
  letter-spacing: -0.04em;
}

.todo-heading p:last-child {
  margin: 7px 0 0;
  color: #64748b;
  font-size: 13px;
}

.todo-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 14px;
  padding: 54px 20px;
  border: 1px dashed #dbe3ec;
  border-radius: 14px;
  color: #94a3b8;
  background: #fff;
  font-size: 13px;
}

.todo-empty p {
  margin: 0;
}

.todo-detail {
  padding: 24px;
  border: 1px solid #e8edf3;
  border-radius: 14px;
  background: #fff;
  box-shadow: 0 10px 26px rgba(15, 23, 42, 0.03);
}

.detail-title-row {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}

.detail-title-row h2 {
  min-width: 0;
  flex: 1;
  margin: 0;
  color: #1e293b;
  font-size: 20px;
  font-weight: 680;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.detail-meta {
  margin: 8px 0 0;
  color: #94a3b8;
  font-size: 11px;
}

.detail-actions {
  display: flex;
  gap: 8px;
  margin-top: 18px;
}

.convert-panel,
.converted-panel {
  margin-top: 24px;
  padding-top: 18px;
  border-top: 1px solid #eef1f5;
}

.convert-panel h3,
.converted-panel h3 {
  margin: 0;
  color: #334155;
  font-size: 13px;
  font-weight: 650;
}

.convert-panel p,
.converted-note {
  margin: 7px 0 0;
  color: #64748b;
  font-size: 12px;
  line-height: 1.6;
}

.convert-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 14px;
}

.target-id {
  margin: 12px 0 0;
  color: #64748b;
  font-size: 11px;
  overflow-wrap: anywhere;
}

.target-id code {
  padding: 2px 5px;
  border-radius: 5px;
  background: #f1f5f9;
  font-size: 10px;
}

.edit-error {
  margin-bottom: 12px;
}
</style>
