<script setup lang="ts">
import { ref } from 'vue'
import { RouterLink, useRouter } from 'vue-router'

import { useAuthStore } from '@/stores/auth'
import { useUiStore } from '@/stores/ui'

const auth = useAuthStore()
const ui = useUiStore()
const router = useRouter()
const quickCaptureOpen = ref(false)

defineOptions({ name: 'AppSidebar' })

const navigation = [
  {
    label: '任务空间',
    to: '/workspace',
    icon: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  },
  {
    label: '收件箱',
    to: '/inbox',
    icon: 'M4 5h16v14H4zM4 14h5l2 3h2l2-3h5',
  },
  {
    label: '每日复盘',
    to: '/review',
    icon: 'M7 3h10v18H7zM10 8h4M10 12h4M10 16h2',
  },
  {
    label: '设置',
    to: '/settings',
    icon: 'M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4zM19.4 15a1.7 1.7 0 0 0 .34 1.86l.06.06-2.12 2.12-.06-.06a1.7 1.7 0 0 0-1.86-.34 1.7 1.7 0 0 0-1.03 1.56V20h-3v-.09A1.7 1.7 0 0 0 10.68 18a1.7 1.7 0 0 0-1.86.34l-.06.06-2.12-2.12.06-.06A1.7 1.7 0 0 0 7.04 15a1.7 1.7 0 0 0-1.56-1.03H5v-3h.09A1.7 1.7 0 0 0 6.68 9.9a1.7 1.7 0 0 0-.34-1.86l-.06-.06 2.12-2.12.06.06A1.7 1.7 0 0 0 10.32 6.2a1.7 1.7 0 0 0 1.03-1.56V4h3v.09a1.7 1.7 0 0 0 1.03 1.56 1.7 1.7 0 0 0 1.86-.34l.06-.06 2.12 2.12-.06.06a1.7 1.7 0 0 0-.34 1.86 1.7 1.7 0 0 0 1.56 1.03H20v3h-.09A1.7 1.7 0 0 0 19.4 15z',
  },
]

async function handleSignOut() {
  try {
    await auth.signOut()
  } catch {
    // signOut clears the local session even when the remote request fails.
  }
  await router.replace('/login')
}
</script>

<template>
  <aside class="sidebar" :class="{ collapsed: ui.sidebarCollapsed }" data-testid="sidebar">
    <div class="sidebar-brand">
      <span class="brand-mark">M</span>
      <span class="brand-copy">MindMap</span>
    </div>

    <nav class="sidebar-nav" aria-label="主导航">
      <RouterLink
        v-for="item in navigation"
        :key="item.to"
        :to="item.to"
        class="nav-item"
        :title="item.label"
        :aria-label="item.label"
      >
        <span class="nav-icon">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path :d="item.icon" />
          </svg>
        </span>
        <span class="nav-label">{{ item.label }}</span>
      </RouterLink>

      <button
        class="nav-item quick-capture"
        type="button"
        title="快速收集"
        aria-label="快速收集"
        @click="quickCaptureOpen = true"
      >
        <span class="nav-icon">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M13 2 4 14h6l-1 8 9-12h-6z" />
          </svg>
        </span>
        <span class="nav-label">快速收集</span>
        <span class="nav-badge">P5</span>
      </button>
    </nav>

    <div class="sidebar-footer">
      <div class="account">
        <span class="account-avatar">{{ auth.user?.email?.slice(0, 1).toUpperCase() ?? '?' }}</span>
        <span class="account-copy">
          <span class="account-caption">当前账号</span>
          <span class="account-email" data-testid="sidebar-user-email">
            {{ auth.user?.email ?? '未登录' }}
          </span>
        </span>
      </div>

      <button class="sign-out" type="button" aria-label="退出登录" @click="handleSignOut">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M10 5H5v14h5M14 8l4 4-4 4M8 12h10" />
        </svg>
        <span>退出登录</span>
      </button>
    </div>
  </aside>

  <el-dialog v-model="quickCaptureOpen" title="快速收集" width="420px">
    <p class="dialog-placeholder">快速收集将在 P5 实现。</p>
    <template #footer>
      <el-button type="primary" @click="quickCaptureOpen = false">知道了</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.sidebar {
  position: relative;
  z-index: 25;
  min-width: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border-right: 1px solid #e7ebf0;
  background: #fff;
  transition: width 180ms ease;
}

.sidebar-brand {
  height: 64px;
  flex: 0 0 64px;
  display: flex;
  align-items: center;
  gap: 11px;
  padding: 0 18px;
  border-bottom: 1px solid #f0f3f7;
  white-space: nowrap;
}

.brand-mark {
  width: 34px;
  height: 34px;
  flex: 0 0 34px;
  display: grid;
  place-items: center;
  border-radius: 10px;
  color: #fff;
  font-size: 16px;
  font-weight: 750;
  background: linear-gradient(145deg, #2563eb, #0ea5e9);
  box-shadow: 0 8px 18px rgba(37, 99, 235, 0.22);
}

.brand-copy {
  color: #0f172a;
  font-size: 18px;
  font-weight: 720;
  letter-spacing: -0.03em;
}

.sidebar-nav {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 18px 12px;
}

.nav-item {
  width: 100%;
  height: 42px;
  display: flex;
  align-items: center;
  gap: 11px;
  padding: 0 12px;
  border: 0;
  border-radius: 9px;
  color: #64748b;
  background: transparent;
  font-size: 14px;
  font-weight: 520;
  text-align: left;
  text-decoration: none;
  white-space: nowrap;
  cursor: pointer;
}

.nav-item:hover {
  color: #1e40af;
  background: #f3f7ff;
}

.nav-item.router-link-active {
  color: #1d4ed8;
  background: #eff6ff;
  font-weight: 650;
}

.nav-icon {
  width: 20px;
  height: 20px;
  flex: 0 0 20px;
  display: grid;
  place-items: center;
}

.nav-icon svg {
  width: 18px;
  height: 18px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.65;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.nav-badge {
  margin-left: auto;
  padding: 1px 5px;
  border-radius: 4px;
  color: #64748b;
  background: #f1f5f9;
  font-size: 9px;
  font-weight: 700;
}

.sidebar-footer {
  flex: 0 0 auto;
  padding: 14px 12px 16px;
  border-top: 1px solid #f0f3f7;
}

.account {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  padding: 4px 6px 12px;
}

.account-avatar {
  width: 30px;
  height: 30px;
  flex: 0 0 30px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  color: #1e40af;
  background: #dbeafe;
  font-size: 12px;
  font-weight: 750;
}

.account-copy {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.account-caption {
  color: #94a3b8;
  font-size: 10px;
}

.account-email {
  overflow: hidden;
  color: #334155;
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sign-out {
  width: 100%;
  height: 36px;
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 0 11px;
  border: 0;
  border-radius: 8px;
  color: #64748b;
  background: transparent;
  font-size: 12px;
  cursor: pointer;
}

.sign-out:hover {
  color: #b91c1c;
  background: #fef2f2;
}

.sign-out svg {
  width: 17px;
  height: 17px;
  flex: 0 0 17px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.collapsed .brand-copy,
.collapsed .nav-label,
.collapsed .nav-badge,
.collapsed .account-copy,
.collapsed .sign-out span {
  display: none;
}

.collapsed .sidebar-brand {
  justify-content: center;
  padding: 0;
}

.collapsed .sidebar-nav {
  align-items: center;
  padding-inline: 10px;
}

.collapsed .nav-item {
  width: 44px;
  justify-content: center;
  padding: 0;
}

.collapsed .sidebar-footer {
  padding-inline: 10px;
}

.collapsed .account {
  justify-content: center;
  padding-inline: 0;
}

.collapsed .sign-out {
  justify-content: center;
  padding: 0;
}

.dialog-placeholder {
  margin: 0;
  color: #475569;
  font-size: 14px;
}

@media (max-width: 899px) {
  .sidebar {
    position: fixed;
    inset: 0 auto 0 0;
    width: 248px;
    box-shadow: 18px 0 50px rgba(15, 23, 42, 0.16);
    transform: translateX(0);
    transition: transform 180ms ease;
  }

  .sidebar.collapsed {
    transform: translateX(-100%);
  }

  .collapsed .brand-copy,
  .collapsed .nav-label,
  .collapsed .nav-badge,
  .collapsed .account-copy,
  .collapsed .sign-out span {
    display: initial;
  }

  .collapsed .sidebar-brand {
    justify-content: flex-start;
    padding: 0 18px;
  }

  .collapsed .sidebar-nav {
    align-items: stretch;
    padding-inline: 12px;
  }

  .collapsed .nav-item {
    width: 100%;
    justify-content: flex-start;
    padding: 0 12px;
  }

  .collapsed .sidebar-footer {
    padding-inline: 12px;
  }

  .collapsed .account {
    justify-content: flex-start;
    padding-inline: 6px;
  }

  .collapsed .sign-out {
    justify-content: flex-start;
    padding: 0 11px;
  }
}
</style>
