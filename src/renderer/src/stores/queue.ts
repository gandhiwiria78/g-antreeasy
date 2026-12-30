import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import type { QueueEvent, QueueSnapshot } from '@shared/queue'
import { useAppStore } from './app'

// Snapshot diambil ulang saat ada event realtime dari PC mana pun, saat koneksi pulih
// (event selama putus tidak bisa diputar ulang), dan sebagai pengaman setiap 30 detik
// (mis. pergantian hari tengah malam).
const SAFETY_POLL_MS = 30_000

export const useQueueStore = defineStore('queue', () => {
  const app = useAppStore()
  const snapshot = ref<QueueSnapshot | null>(null)
  const error = ref<string | null>(null)
  /** Event terakhir yang diterima — dipakai display untuk efek & suara panggilan. */
  const lastEvent = ref<QueueEvent | null>(null)

  let inFlight: Promise<void> | null = null
  let dirty = false

  /** Ambil snapshot; permintaan yang datang saat sedang mengambil digabung menjadi satu ulangan. */
  function refresh(): Promise<void> {
    if (inFlight) {
      dirty = true
      return inFlight
    }
    inFlight = (async () => {
      do {
        dirty = false
        try {
          snapshot.value = await window.api.queue.snapshot()
          error.value = null
        } catch (err) {
          error.value = (err as Error).message
        }
      } while (dirty)
    })().finally(() => (inFlight = null))
    return inFlight
  }

  let users = 0
  let teardown: (() => void) | null = null

  function subscribe(): () => void {
    const offEvent = window.api.queue.onEvent((event) => {
      lastEvent.value = event
      void refresh()
    })
    const stopWatch = watch(
      () => app.dbStatus.connected,
      (connected) => connected && void refresh()
    )
    const offSettings = window.api.branding.onChanged(() => void refresh())
    const timer = setInterval(() => void refresh(), SAFETY_POLL_MS)
    void refresh()
    return () => {
      offEvent()
      offSettings()
      stopWatch()
      clearInterval(timer)
    }
  }

  /** Mulai berlangganan update; kembalikan fungsi untuk berhenti (saat komponen dilepas). */
  function start(): () => void {
    users++
    if (users === 1) teardown = subscribe()
    return () => {
      users--
      if (users === 0) {
        teardown?.()
        teardown = null
      }
    }
  }

  const branding = computed(
    () => snapshot.value?.branding ?? { orgName: 'G-AntreEasy', orgSubtitle: '', runningText: '', logoVersion: null }
  )

  /** Data URL logo CU; dimuat ulang hanya bila versinya berubah. */
  const logo = ref<string | null>(null)
  watch(
    () => branding.value.logoVersion,
    async (version) => {
      if (!version) return void (logo.value = null)
      try {
        logo.value = await window.api.branding.logo()
      } catch {
        /* tetap pakai logo sebelumnya */
      }
    },
    { immediate: true }
  )
  /** Terhubung ke server dan snapshot terakhir berhasil diambil. */
  const online = computed(() => app.dbStatus.connected && !error.value)

  return { snapshot, error, lastEvent, branding, logo, online, refresh, start }
})
