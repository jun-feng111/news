import { createApp } from 'vue'
import ElementPlus from 'element-plus'
import 'element-plus/dist/index.css'
import { ArrowLeft, Loading, Search } from '@element-plus/icons-vue'
import App from './App.vue'
import router from './router'
import i18n from './i18n'
import './style.css'

const app = createApp(App)

// 只全局注册未在页面内显式 import 的少量图标，避免把全部 ~290 个图标打进首屏
for (const component of [ArrowLeft, Loading, Search]) {
  app.component(component.name, component)
}

app.use(ElementPlus)
app.use(router)
app.use(i18n)
app.mount('#app')
