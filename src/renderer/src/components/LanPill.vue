<script setup lang="ts">
import { computed } from 'vue'
import { storeToRefs } from 'pinia'
import { useAppStore } from '@renderer/stores/app'
import { useQueueStore } from '@renderer/stores/queue'

withDefaults(defineProps<{ size?: 'md' | 'lg' }>(), { size: 'md' })

const { config, dbStatus } = storeToRefs(useAppStore())
const { error, online } = storeToRefs(useQueueStore())

const label = computed(() => {
  if (!online.value) {
    if (dbStatus.value.reconnecting) return `Terputus — menyambung ulang (${dbStatus.value.attempt})…`
    return dbStatus.value.message === 'Menghubungkan ke server…' ? 'Menghubungkan…' : 'Terputus dari server'
  }
  if (config.value?.server.enabled) return 'Terhubung · server di PC ini'
  return `Terhubung ke server LAN (${config.value?.db.host})`
})
const detail = computed(() => (online.value ? dbStatus.value.message : (error.value ?? dbStatus.value.message)))
</script>

<template>
  <div
    class="inline-flex items-center gap-2 rounded-full px-4 font-bold uppercase tracking-wide"
    :class="[
      online ? 'bg-brand-tint text-brand' : 'bg-offline-tint text-offline',
      size === 'lg' ? 'py-1.5 text-[13px]' : 'py-1 text-[12px]'
    ]"
    :title="detail"
  >
    <span class="relative flex size-2.5">
      <span
        class="absolute inline-flex size-full rounded-full"
        :class="online ? 'bg-online animate-pulse-slow' : 'bg-offline animate-blink'"
      />
      <span class="relative inline-flex size-2.5 rounded-full" :class="online ? 'bg-online' : 'bg-offline'" />
    </span>
    {{ label }}
  </div>
</template>
