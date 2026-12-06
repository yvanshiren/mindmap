<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { useAuthStore } from '@/stores/auth'

const auth = useAuthStore()
const route = useRoute()
const router = useRouter()

const mode = ref<'login' | 'register'>('login')
const email = ref('')
const password = ref('')
const errorMessage = ref('')
const confirmationSent = ref(false)

const isRegister = computed(() => mode.value === 'register')
const title = computed(() => (isRegister.value ? '创建账号' : '欢迎回来'))
const subtitle = computed(() =>
  isRegister.value ? '注册后即可开始整理你的任务空间。' : '登录后继续你的任务树与时间记录。',
)

function redirectAfterAuth(): string {
  const redirect = route.query.redirect
  if (typeof redirect === 'string' && redirect.startsWith('/') && !redirect.startsWith('//')) {
    return redirect === '/login' ? '/workspace' : redirect
  }
  return '/workspace'
}

function toggleMode() {
  mode.value = isRegister.value ? 'login' : 'register'
  errorMessage.value = ''
  confirmationSent.value = false
}

function validate(): boolean {
  if (!email.value.trim()) {
    errorMessage.value = '请输入邮箱'
    return false
  }
  if (!/^\S+@\S+\.\S+$/.test(email.value.trim())) {
    errorMessage.value = '请输入有效的邮箱地址'
    return false
  }
  if (!password.value) {
    errorMessage.value = '请输入密码'
    return false
  }
  if (isRegister.value && password.value.length < 6) {
    errorMessage.value = '密码至少需要 6 位'
    return false
  }
  return true
}

async function handleSubmit() {
  errorMessage.value = ''
  confirmationSent.value = false

  if (!validate() || auth.loading) {
    return
  }

  try {
    if (isRegister.value) {
      const session = await auth.signUp(email.value, password.value)
      if (session) {
        await router.replace(redirectAfterAuth())
        return
      }

      mode.value = 'login'
      password.value = ''
      confirmationSent.value = true
      return
    }

    await auth.signIn(email.value, password.value)
    await router.replace(redirectAfterAuth())
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '操作失败，请稍后重试'
  }
}

onMounted(async () => {
  try {
    await auth.init()
    if (auth.session) {
      await router.replace('/workspace')
    }
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '无法初始化登录状态'
  }
})
</script>

<template>
  <main class="login-page">
    <div class="ambient ambient-one" aria-hidden="true"></div>
    <div class="ambient ambient-two" aria-hidden="true"></div>

    <section class="login-panel">
      <div class="brand-lockup">
        <span class="brand-mark">M</span>
        <span class="brand-name">MindMap</span>
      </div>

      <el-card class="login-card" shadow="never">
        <div class="card-heading">
          <p class="eyebrow">{{ isRegister ? 'NEW ACCOUNT' : 'SIGN IN' }}</p>
          <h1>{{ title }}</h1>
          <p>{{ subtitle }}</p>
        </div>

        <el-alert
          v-if="confirmationSent"
          class="feedback"
          type="success"
          :closable="false"
          show-icon
          title="确认邮件已发送"
          description="请查收邮箱并完成验证后再登录。"
        />

        <el-alert
          v-if="errorMessage"
          class="feedback"
          type="error"
          :closable="false"
          show-icon
          :title="errorMessage"
        />

        <el-form class="auth-form" @submit.prevent="handleSubmit">
          <el-form-item label="邮箱">
            <el-input
              v-model="email"
              size="large"
              type="email"
              autocomplete="email"
              placeholder="you@example.com"
              @keyup.enter="handleSubmit"
            />
          </el-form-item>

          <el-form-item label="密码">
            <el-input
              v-model="password"
              size="large"
              type="password"
              show-password
              :autocomplete="isRegister ? 'new-password' : 'current-password'"
              placeholder="请输入密码"
              @keyup.enter="handleSubmit"
            />
          </el-form-item>

          <el-button
            class="submit-button"
            type="primary"
            size="large"
            native-type="submit"
            :loading="auth.loading"
          >
            {{ isRegister ? '注册' : '登录' }}
          </el-button>
        </el-form>

        <div class="mode-switch">
          <span>{{ isRegister ? '已经有账号？' : '还没有账号？' }}</span>
          <el-button link type="primary" :disabled="auth.loading" @click="toggleMode">
            {{ isRegister ? '返回登录' : '立即注册' }}
          </el-button>
        </div>
      </el-card>

      <p class="login-footnote">个人任务树与时间追踪</p>
    </section>
  </main>
</template>

<style scoped>
.login-page {
  position: relative;
  min-height: 100vh;
  display: grid;
  place-items: center;
  overflow: hidden;
  padding: 32px 20px;
  background:
    radial-gradient(circle at 18% 18%, rgba(37, 99, 235, 0.16), transparent 34%),
    radial-gradient(circle at 82% 76%, rgba(14, 165, 233, 0.12), transparent 32%),
    #f5f7fb;
}

.ambient {
  position: absolute;
  border-radius: 999px;
  border: 1px solid rgba(37, 99, 235, 0.12);
  pointer-events: none;
}

.ambient-one {
  width: 520px;
  height: 520px;
  top: -260px;
  left: -180px;
}

.ambient-two {
  width: 420px;
  height: 420px;
  right: -190px;
  bottom: -230px;
}

.login-panel {
  position: relative;
  z-index: 1;
  width: min(100%, 430px);
}

.brand-lockup {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  margin-bottom: 22px;
}

.brand-mark {
  width: 38px;
  height: 38px;
  display: grid;
  place-items: center;
  border-radius: 12px;
  color: #fff;
  font-size: 18px;
  font-weight: 750;
  background: linear-gradient(145deg, #2563eb, #0ea5e9);
  box-shadow: 0 10px 24px rgba(37, 99, 235, 0.24);
}

.brand-name {
  color: #0f172a;
  font-size: 21px;
  font-weight: 720;
  letter-spacing: -0.03em;
}

.login-card {
  border: 1px solid rgba(148, 163, 184, 0.24);
  border-radius: 20px;
  background: rgba(255, 255, 255, 0.94);
  box-shadow: 0 28px 70px rgba(15, 23, 42, 0.1);
  backdrop-filter: blur(16px);
}

.login-card :deep(.el-card__body) {
  padding: 34px 34px 30px;
}

.card-heading {
  margin-bottom: 24px;
}

.eyebrow {
  margin: 0 0 9px;
  color: #2563eb;
  font-size: 11px;
  font-weight: 750;
  letter-spacing: 0.16em;
}

.card-heading h1 {
  margin: 0;
  color: #0f172a;
  font-size: 30px;
  font-weight: 720;
  letter-spacing: -0.035em;
}

.card-heading p:last-child {
  margin: 8px 0 0;
  color: #64748b;
  font-size: 14px;
  line-height: 1.6;
}

.feedback {
  margin-bottom: 18px;
}

.auth-form :deep(.el-form-item) {
  display: block;
  margin-bottom: 18px;
}

.auth-form :deep(.el-form-item__label) {
  display: block;
  height: auto;
  margin-bottom: 7px;
  color: #334155;
  font-size: 13px;
  font-weight: 650;
  line-height: 1.4;
}

.auth-form :deep(.el-form-item__content) {
  display: block;
}

.auth-form :deep(.el-input__wrapper) {
  border-radius: 10px;
  box-shadow: 0 0 0 1px #dbe2ea inset;
}

.auth-form :deep(.el-input__wrapper.is-focus) {
  box-shadow: 0 0 0 1px #2563eb inset;
}

.submit-button {
  width: 100%;
  height: 44px;
  margin-top: 4px;
  border-radius: 10px;
  font-weight: 650;
}

.mode-switch {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 2px;
  margin-top: 22px;
  color: #64748b;
  font-size: 13px;
}

.login-footnote {
  margin: 18px 0 0;
  color: #94a3b8;
  font-size: 12px;
  text-align: center;
  letter-spacing: 0.04em;
}

@media (max-width: 520px) {
  .login-card :deep(.el-card__body) {
    padding: 28px 22px 24px;
  }
}
</style>
