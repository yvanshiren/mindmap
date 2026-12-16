import { createPinia } from 'pinia'
import { createApp } from 'vue'

import App from './App.vue'
import BallWindow from './desktop/BallWindow.vue'
import router from './router'
import 'element-plus/es/components/message/style/css'
import './styles/base.css'

const isBallWindow = new URLSearchParams(window.location.search).get('window') === 'ball'

if (isBallWindow) {
  document.documentElement.style.background = 'transparent'
  document.body.style.background = 'transparent'
  const appRoot = document.getElementById('app')
  if (appRoot) {
    appRoot.style.background = 'transparent'
  }
  document.body.style.minWidth = '0'
  document.body.style.overflow = 'hidden'

  createApp(BallWindow).use(createPinia()).mount('#app')
} else {
  createApp(App).use(createPinia()).use(router).mount('#app')
}
