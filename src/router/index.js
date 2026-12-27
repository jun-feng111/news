import { createRouter, createWebHashHistory } from 'vue-router'

const routes = [
  { path: '/', name: 'home', component: () => import('../views/Home.vue') },
  { path: '/articles', name: 'articles', component: () => import('../views/Articles.vue') },
  { path: '/category/:cat', name: 'category', component: () => import('../views/Category.vue') },
  { path: '/detail/:id', name: 'detail', component: () => import('../views/Detail.vue') },
  { path: '/industry', name: 'industry', component: () => import('../views/Industry.vue') },
  { path: '/policy-daily', name: 'policy-daily', component: () => import('../views/PolicyDaily.vue') },
  { path: '/proposal', name: 'proposal', component: () => import('../views/Proposal.vue') },
  { path: '/knowledge', name: 'knowledge', component: () => import('../views/Knowledge.vue') },
  { path: '/settings', name: 'settings', component: () => import('../views/Settings.vue') },
]

export default createRouter({
  history: createWebHashHistory(),
  routes,
})