import { createRouter, createWebHashHistory } from 'vue-router'
import SetupView from './views/SetupView.vue'
import DisplayView from './views/DisplayView.vue'
import CallerView from './views/CallerView.vue'
import AdminView from './views/AdminView.vue'
import PrintView from './views/PrintView.vue'

// Rute awal ditentukan main process sesuai peran PC (#/display, #/caller, ...).
export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', redirect: '/setup' },
    { path: '/setup', component: SetupView },
    { path: '/display', component: DisplayView },
    { path: '/caller', component: CallerView },
    { path: '/admin', component: AdminView },
    { path: '/print', component: PrintView }
  ]
})
