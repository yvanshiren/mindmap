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
const selectedMapId = ref('')
const parentMexId = ref('')
const treeData = ref<TreeOption[]>([])
const loadingTree = ref(false)
const converting = ref(false)
const errorMessage = ref('')

const selectedCount = computed(() => props.itemIds.length)
const canConvert = computed(
  () =>
    selectedCount.value > 0 &&
    !!selectedMapId.value &&
    !!parentMexId.value &&
    treeData.value.length > 0 &&
    !converting.value &&
    !loadingTree.value,
)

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
  errorMessage.value = ''
  parentMexId.value = ''
  treeData.value = []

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

function close() {
  if (!converting.value) {
    emit('update:open', false)
  }
}

async function confirmConvert() {
  if (!canConvert.value) {
    return
  }

  converting.value = true
  errorMessage.value = ''
  try {
    const result = await inbox.convert(
      props.itemIds,
      selectedMapId.value,
      parentMexId.value || undefined,
    )
    maps.setRevision(selectedMapId.value, result.revision)
    maps.applyRootStatus(result.affectedTasks)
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
    <p class="convert-summary">将 {{ selectedCount }} 条收件内容转化为任务节点。</p>
    <el-alert
      v-if="errorMessage"
      type="error"
      :closable="false"
      :title="errorMessage"
      class="convert-error"
    />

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

    <template #footer>
      <el-button :disabled="converting" @click="close">取消</el-button>
      <el-button
        type="primary"
        :disabled="!canConvert"
        :loading="converting"
        data-testid="confirm-convert"
        @click="confirmConvert"
      >
        确认转化
      </el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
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
</style>
