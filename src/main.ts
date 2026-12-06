import { createPinia } from 'pinia'
import { createApp } from 'vue'

import App from './App.vue'
import router from './router'
import 'element-plus/es/components/message/style/css'
import './styles/base.css'

createApp(App).use(createPinia()).use(router).mount('#app')
