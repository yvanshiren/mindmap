<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { computed, ref, watch } from 'vue'

import { loadTasks } from '@/services/tasks'
import { useInboxStore } from '@/stores/inbox'
import { useMapsStore } from '@/stores/maps'
import type { TaskNode } from '@/types/domain'
import { buildTree } from '@/utils/tree'

interface TreeOption {
  value: string
  label: string
  children?: TreeOption[]
}

type ConvertMode = 'existing' | 'new-map'

const props = defineProps<{
  open: boolean
  itemIds: string[]
}>()
const emit = defineEmits<{
  'update:open': [open: boolean]
  converted: []
}>()

const maps = useMapsStore()
const inbox = useInboxStore()
const mode = ref<ConvertMode>('existing')
const selectedMapId = ref('')
const parentMexId = ref('')
const treeData = ref<TreeOption[]>([])
const loadingTree = ref(false)
const converting = ref(false)
const errorMessage = ref('')
// New-space conversions are sequential and may partially fail. Keep the ids
// still pending so a retry only touches what is left.
const remainingIds = ref<string[]>([])
const successCount = ref(0)

const selectedCount = computed(() => remainingIds.value.length)
const canConvertExisting = computed(
  () =>
    mode.value === 'existing' &&
    selectedCount.value > 0 &&
    !!selectedMapId.value &&
    !!parentMexId.value &&
    treeData.value.length > 0 &&
    !converting.value &&
    !loadingTree.value,
)
const canConvertNewMap = computed(
  () => mode.value === 'new-map' && selectedCount.value > 0 && !converting.value,
)
const canConfirm = computed(() =>
  mode.value === 'existing' ? canConvertExisting.value : canConvertNewMap.value,
)
const confirmLabel = computed(() => {
  if (mode.value === 'new-map' && successCount.value > 0 && selectedCount.value > 0) {
    return `重试剩余 (${selectedCount.value})`
  }
  return '确认转化'
})

function toTreeOption(node: TaskNode, label = node.title): TreeOption {
  return {
    value: node.mexId,
    label,
    children:
      node.children.length > 0
        ? node.children.map((child) => toTreeOption(child))
        : undefined,
  }
}

async function loadParentTree(mapId: string) {
  if (!mapId) {
    treeData.value = []
    parentMexId.value = ''
    return
  }

  loadingTree.value = true
  errorMessage.value = ''
  try {
    const rows = await loadTasks(mapId)
    const root = buildTree(rows)
    treeData.value = [toTreeOption(root, '根节点')]
    parentMexId.value = root.mexId
  } catch (error) {
    treeData.value = []
    parentMexId.value = ''
    errorMessage.value = error instanceof Error ? error.message : '加载任务树失败'
  } finally {
    loadingTree.value = false
  }
}

async function initialize() {
  mode.value = 'existing'
  errorMessage.value = ''
  parentMexId.value = ''
  treeData.value = []
  remainingIds.value = [...props.itemIds]
  successCount.value = 0

  if (maps.list.length === 0) {
    try {
      await maps.load()
    } catch (error) {
      errorMessage.value = error instanceof Error ? error.message : '加载任务空间失败'
      return
    }
  }

  const preferred = maps.currentId ?? maps.activeMaps[0]?.id ?? maps.list[0]?.id ?? ''
  selectedMapId.value = preferred
  await loadParentTree(preferred)
}

async function changeMap(mapId: string) {
  selectedMapId.value = mapId
  await loadParentTree(mapId)
}

function setMode(next: ConvertMode) {
  if (converting.value || mode.value === next) {
    return
  }
  mode.value = next
  errorMessage.value = ''
}

function close() {
  if (!converting.value) {
    emit('update:open', false)
  }
}

async function convertExisting() {
  if (!canConvertExisting.value) {
    return
  }

  converting.value = true
  errorMessage.value = ''
  try {
    const ids = [...remainingIds.value]
    const result = await inbox.convert(
      ids,
      selectedMapId.value,
      parentMexId.value || undefined,
    )
    maps.setRevision(selectedMapId.value, result.revision)
    maps.applyRootStatus(result.affectedTasks)
    remainingIds.value = []
    ElMessage.success(`已转化为 ${result.tasks.length} 个任务`)
    emit('converted')
    emit('update:open', false)
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '转化失败，请稍后重试'
    ElMessage.error(errorMessage.value)
  } finally {
    converting.value = false
  }
}

async function convertEachToNewMap() {
  if (!canConvertNewMap.value) {
    return
  }

  converting.value = true
  errorMessage.value = ''
  const ids = [...remainingIds.value]
  let succeeded = 0
  let lastError = ''

  // Sequential on purpose: each item creates its own map, and serial execution
  // keeps partial failures recoverable.
  for (const id of ids) {
    try {
      await inbox.convertToNewMap(id)
      succeeded += 1
      successCount.value += 1
      remainingIds.value = remainingIds.value.filter((entry) => entry !== id)
    } catch (error) {
      lastError = error instanceof Error ? error.message : '创建任务空间失败'
    }
  }

  if (succeeded > 0) {
    try {
      await maps.load()
    } catch {
      // The conversions succeeded; the map list can refresh on the next visit.
    }
    emit('converted')
  }

  const failed = remainingIds.value.length
  if (failed === 0) {
    ElMessage.success(`已新建 ${succeeded} 个任务空间`)
    emit('update:open', false)
  } else {
    errorMessage.value = `成功 ${succeeded} 条，失败 ${failed} 条${
      lastError ? `：${lastError}` : ''
    }。失败条目仍保留在待办。`
    ElMessage.error(errorMessage.value)
  }

  converting.value = false
}

function confirmConvert() {
  if (mode.value === 'existing') {
    void convertExisting()
  } else {
    void convertEachToNewMap()
  }
}

watch(
  () => props.open,
  (open) => {
    if (open) {
      void initialize()
    }
  },
)
</script>

<template>
  <el-dialog
    :model-value="open"
    title="转化为任务"
    width="520px"
    data-testid="convert-dialog"
    :close-on-click-modal="!converting"
    :close-on-press-escape="!converting"
    @update:model-value="emit('update:open', $event)"
  >
    <div class="mode-switch" role="tablist" aria-label="转化方式">
      <button
        type="button"
        role="tab"
        :aria-selected="mode === 'existing'"
        :class="{ active: mode === 'existing' }"
        data-testid="convert-mode-existing"
        :disabled="converting"
        @click="setMode('existing')"
      >
        插入现有空间
      </button>
      <button
        type="button"
        role="tab"
        :aria-selected="mode === 'new-map'"
        :class="{ active: mode === 'new-map' }"
        data-testid="convert-mode-new-map"
        :disabled="converting"
        @click="setMode('new-map')"
      >
        新建任务空间
      </button>
    </div>

    <p v-if="mode === 'existing'" class="convert-summary">
      将 {{ selectedCount }} 条待办插入所选任务空间，成为父节点下的子任务。
    </p>
    <p v-else class="convert-summary">
      每条待办会各自新建一个任务空间（空间标题即待办内容），共 {{ selectedCount }} 条。
    </p>

    <el-alert
      v-if="errorMessage"
      type="error"
      :closable="false"
      :title="errorMessage"
      class="convert-error"
    />

    <template v-if="mode === 'existing'">
      <div class="field-block">
        <span class="field-label">任务空间</span>
        <el-select
          :model-value="selectedMapId"
          class="field-control"
          placeholder="选择任务空间"
          @change="changeMap"
        >
          <el-option
            v-for="map in maps.list"
            :key="map.id"
            :value="map.id"
            :label="map.rootStatus === 'completed' ? `${map.title}（已完成）` : map.title"
          />
        </el-select>
      </div>

      <div class="field-block">
        <span class="field-label">父节点</span>
        <el-tree-select
          v-model="parentMexId"
          :data="treeData"
          :loading="loadingTree"
          check-strictly
          :render-after-expand="false"
          class="field-control"
          placeholder="选择父节点"
          data-testid="parent-node-select"
        />
      </div>
    </template>

    <p v-else class="mode-note">
      每条待办都会生成独立的任务空间与根任务节点，不会合并到同一个空间。
    </p>

    <template #footer>
      <el-button :disabled="converting" @click="close">取消</el-button>
      <el-button
        type="primary"
        :disabled="!canConfirm"
        :loading="converting"
        data-testid="confirm-convert"
        @click="confirmConvert"
      >
        {{ confirmLabel }}
      </el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.mode-switch {
  display: inline-flex;
  gap: 3px;
  margin-bottom: 16px;
  padding: 3px;
  border: 1px solid #e2e8f0;
  border-radius: 10px;
  background: #fff;
}

.mode-switch button {
  min-height: 32px;
  padding: 0 11px;
  border: 0;
  border-radius: 7px;
  color: #64748b;
  background: transparent;
  font-size: 12px;
  cursor: pointer;
}

.mode-switch button.active {
  color: #1d4ed8;
  background: #eff6ff;
  font-weight: 650;
}

.mode-switch button:disabled {
  cursor: not-allowed;
  opacity: 0.6;
}

.convert-summary {
  margin: 0 0 16px;
  color: #475569;
  font-size: 13px;
}

.convert-error {
  margin-bottom: 14px;
}

.field-block {
  margin-top: 14px;
}

.field-label {
  display: block;
  margin-bottom: 7px;
  color: #64748b;
  font-size: 11px;
  font-weight: 650;
}

.field-control {
  width: 100%;
}

.mode-note {
  margin: 14px 0 0;
  padding: 10px 12px;
  border-radius: 9px;
  color: #64748b;
  background: #f8fafc;
  font-size: 12px;
  line-height: 1.6;
}
</style>
