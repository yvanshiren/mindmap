<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { computed, onMounted, ref } from 'vue'

import ConvertDialog from '@/components/inbox/ConvertDialog.vue'
import AppShell from '@/components/layout/AppShell.vue'
import { useInboxStore } from '@/stores/inbox'
import { useMapsStore } from '@/stores/maps'
import type { InboxItem } from '@/types/domain'

const inbox = useInboxStore()
const maps = useMapsStore()
const activeTab = ref<'pending' | 'converted'>('pending')
const selectedIds = ref<string[]>([])
const convertOpen = ref(false)
const convertIds = ref<string[]>([])

const editOpen = ref(false)
const editingItem = ref<InboxItem | null>(null)
const editContent = ref('')
const editSaving = ref(false)
const editError = ref('')

const pending = computed(() => inbox.pendingItems)
const converted = computed(() => inbox.convertedItems)
const allSelected = computed(
  () => pending.value.length > 0 && pending.value.every((item) => selectedIds.value.includes(item.id)),
)
const someSelected = computed(
  () => selectedIds.value.length > 0 && !allSelected.value,
)
const convertLabel = computed(() =>
  selectedIds.value.length > 0 ? `转化所选 (${selectedIds.value.length})` : '全部转化',
)

onMounted(async () => {
  try {
    await Promise.all([
      inbox.load(),
      maps.list.length === 0 ? maps.load() : Promise.resolve(),
    ])
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '加载收件箱失败')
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

function toggleItem(id: string, checked: unknown) {
  selectedIds.value = Boolean(checked)
    ? [...new Set([...selectedIds.value, id])]
    : selectedIds.value.filter((itemId) => itemId !== id)
}

function toggleAll(checked: unknown) {
  selectedIds.value = Boolean(checked) ? pending.value.map((item) => item.id) : []
}

function openConvert(ids: string[]) {
  if (ids.length === 0) {
    return
  }
  convertIds.value = ids
  convertOpen.value = true
}

function openBulkConvert() {
  openConvert(selectedIds.value.length > 0 ? selectedIds.value : pending.value.map((item) => item.id))
}

function handleConverted() {
  selectedIds.value = []
  activeTab.value = 'pending'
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
    selectedIds.value = selectedIds.value.filter((id) => id !== item.id)
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '删除失败')
  }
}
</script>

<template>
  <AppShell>
    <section class="inbox-page" data-testid="inbox-view">
      <header class="inbox-heading">
        <div>
          <p class="eyebrow">INBOX</p>
          <h1>收件箱</h1>
          <p>待整理 {{ pending.length }} 条，先收集，再整理进任务树。</p>
        </div>
        <el-button
          type="primary"
          :disabled="pending.length === 0"
          data-testid="open-convert"
          @click="openBulkConvert"
        >
          {{ convertLabel }}
        </el-button>
      </header>

      <div class="tab-bar">
        <button
          type="button"
          :class="{ active: activeTab === 'pending' }"
          data-testid="inbox-tab-pending"
          @click="activeTab = 'pending'"
        >
          待整理 <span>{{ pending.length }}</span>
        </button>
        <button
          type="button"
          :class="{ active: activeTab === 'converted' }"
          data-testid="inbox-tab-converted"
          @click="activeTab = 'converted'"
        >
          已转化 <span>{{ converted.length }}</span>
        </button>
      </div>

      <div v-if="inbox.loading" class="inbox-empty">加载中…</div>
      <div v-else-if="inbox.items.length === 0" class="inbox-empty" data-testid="inbox-empty">
        收件箱是空的
      </div>

      <template v-else-if="activeTab === 'pending'">
        <div v-if="pending.length > 0" class="selection-bar">
          <el-checkbox
            :model-value="allSelected"
            :indeterminate="someSelected"
            data-testid="select-all-inbox"
            @change="toggleAll"
          >
            全选
          </el-checkbox>
          <span>{{ selectedIds.length }} 条已选择</span>
        </div>
        <div v-else class="inbox-empty">没有待整理条目</div>

        <article
          v-for="item in pending"
          :key="item.id"
          class="inbox-item"
          data-testid="inbox-item"
        >
          <el-checkbox
            :model-value="selectedIds.includes(item.id)"
            class="item-checkbox"
            @change="(checked: unknown) => toggleItem(item.id, checked)"
          />
          <div class="item-main">
            <p class="item-content" data-testid="inbox-item-content">{{ item.content }}</p>
            <span class="item-time">收集于 {{ formatDateTime(item.createdAt) }}</span>
          </div>
          <div class="item-actions">
            <el-button link type="primary" data-testid="inbox-edit" @click="openEdit(item)">
              编辑
            </el-button>
            <el-button link type="primary" data-testid="inbox-convert-one" @click="openConvert([item.id])">
              转化
            </el-button>
            <el-popconfirm
              title="确定删除这条收集内容？"
              confirm-button-text="删除"
              cancel-button-text="取消"
              @confirm="removeItem(item)"
            >
              <template #reference>
                <el-button link type="danger" data-testid="inbox-delete">删除</el-button>
              </template>
            </el-popconfirm>
          </div>
        </article>
      </template>

      <template v-else>
        <div v-if="converted.length === 0" class="inbox-empty">暂无已转化条目</div>
        <article
          v-for="item in converted"
          :key="item.id"
          class="inbox-item converted-item"
          data-testid="converted-item"
        >
          <div class="item-main">
            <p class="item-content">{{ item.content }}</p>
            <span class="item-time">转化于 {{ formatDateTime(item.updatedAt) }}</span>
          </div>
          <div class="converted-meta">
            <el-tag type="success" effect="light">已转化</el-tag>
            <span v-if="item.targetTaskId" class="target-id">
              目标任务：{{ item.targetTaskId }}
            </span>
          </div>
        </article>
      </template>
    </section>

    <el-dialog v-model="editOpen" title="编辑收件内容" width="440px">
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

    <ConvertDialog
      v-model:open="convertOpen"
      :item-ids="convertIds"
      @converted="handleConverted"
    />
  </AppShell>
</template>

<style scoped>
.inbox-page {
  max-width: 980px;
  height: 100%;
  overflow: auto;
  margin: 0 auto;
  padding: 28px clamp(18px, 3.5vw, 40px);
}

.inbox-heading {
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

.inbox-heading h1 {
  margin: 0;
  color: #0f172a;
  font-size: 32px;
  font-weight: 720;
  letter-spacing: -0.04em;
}

.inbox-heading p:last-child {
  margin: 7px 0 0;
  color: #64748b;
  font-size: 13px;
}

.tab-bar {
  display: inline-flex;
  gap: 3px;
  padding: 3px;
  border: 1px solid #e2e8f0;
  border-radius: 10px;
  background: #fff;
}

.tab-bar button {
  padding: 7px 11px;
  border: 0;
  border-radius: 7px;
  color: #64748b;
  background: transparent;
  font-size: 12px;
  cursor: pointer;
}

.tab-bar button.active {
  color: #1d4ed8;
  background: #eff6ff;
  font-weight: 650;
}

.tab-bar span {
  margin-left: 4px;
  color: #94a3b8;
  font-size: 10px;
}

.selection-bar {
  display: flex;
  align-items: center;
  gap: 12px;
  margin: 16px 0 8px;
  padding: 8px 10px;
  border-radius: 9px;
  color: #64748b;
  background: #f8fafc;
  font-size: 11px;
}

.inbox-empty {
  margin-top: 16px;
  padding: 42px 20px;
  border: 1px dashed #dbe3ec;
  border-radius: 14px;
  color: #94a3b8;
  background: #fff;
  font-size: 13px;
  text-align: center;
}

.inbox-item {
  display: flex;
  align-items: flex-start;
  gap: 11px;
  margin-top: 9px;
  padding: 14px;
  border: 1px solid #e8edf3;
  border-radius: 12px;
  background: #fff;
  box-shadow: 0 8px 22px rgba(15, 23, 42, 0.025);
}

.item-checkbox {
  margin-top: 1px;
}

.item-main {
  min-width: 0;
  flex: 1;
}

.item-content {
  margin: 0;
  color: #1e293b;
  font-size: 14px;
  line-height: 1.6;
  overflow-wrap: anywhere;
}

.item-time {
  display: block;
  margin-top: 5px;
  color: #94a3b8;
  font-size: 10px;
}

.item-actions {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
}

.converted-item {
  align-items: center;
}

.converted-meta {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 5px;
}

.target-id {
  max-width: 210px;
  overflow: hidden;
  color: #94a3b8;
  font-size: 9px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.edit-error {
  margin-bottom: 12px;
}
</style>
