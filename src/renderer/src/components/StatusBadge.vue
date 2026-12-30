<script setup lang="ts">
import { computed } from 'vue'
import type { TicketStatus } from '@shared/queue'

const props = defineProps<{ status: TicketStatus | null }>()

const STYLES: Record<TicketStatus | 'idle', { label: string; cls: string }> = {
  waiting: { label: 'Menunggu', cls: 'bg-waiting-tint text-waiting' },
  called: { label: 'Dipanggil', cls: 'bg-called-tint text-called' },
  serving: { label: 'Dilayani', cls: 'bg-serving-tint text-serving' },
  done: { label: 'Selesai', cls: 'bg-done-tint text-done ring-1 ring-line' },
  skipped: { label: 'Dilewati', cls: 'bg-skipped-tint text-skipped' },
  no_show: { label: 'Tidak hadir', cls: 'bg-skipped-tint text-skipped' },
  idle: { label: 'Siap', cls: 'bg-waiting-tint text-waiting' }
}

const style = computed(() => STYLES[props.status ?? 'idle'])
</script>

<template>
  <span
    class="inline-flex items-center rounded-badge px-2.5 py-0.5 text-[12px] font-bold uppercase leading-4 tracking-[0.05em]"
    :class="style.cls"
  >
    {{ style.label }}
  </span>
</template>
