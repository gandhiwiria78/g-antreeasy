import { defineStore } from 'pinia'
import { ref } from 'vue'
import type { AppInfo } from '@shared/api'
import type { DbStatus, PublicAppConfig } from '@shared/types'

export const useAppStore = defineStore('app', () => {
  const config = ref<PublicAppConfig | null>(null)
  const info = ref<AppInfo | null>(null)
  const dbStatus = ref<DbStatus>({
    connected: false,
    reconnecting: false,
    attempt: 0,
    message: 'Memeriksa…',
    appliedMigrations: []
  })

  let unsubscribe: (() => void) | null = null

  async function init(): Promise<void> {
    const [cfg, appInfo, status] = await Promise.all([
      window.api.config.get(),
      window.api.app.info(),
      window.api.db.status()
    ])
    config.value = cfg
    info.value = appInfo
    dbStatus.value = status
    unsubscribe?.()
    unsubscribe = window.api.db.onStatus((s) => (dbStatus.value = s))
  }

  return { config, info, dbStatus, init }
})
