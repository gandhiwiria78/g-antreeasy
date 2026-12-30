<script setup lang="ts">
import { computed } from 'vue'
import { serviceTone, type CounterQueueState } from '@shared/queue'
import StatusBadge from '@renderer/components/StatusBadge.vue'

/** translucent: kaca 70% di atas gambar latar. */
const props = defineProps<{ counter: CounterQueueState; prefix: string; translucent?: boolean }>()
const ticket = computed(() => props.counter.active)
</script>

<template>
  <!-- Horizontal agar muat di bawah panel promo 16:9: info loket kiri, nomor besar kanan -->
  <article
    class="relative flex items-center justify-between gap-4 overflow-hidden rounded-card px-5 pt-5 pb-4"
    :class="[serviceTone(prefix), translucent ? 'glass' : 'bg-card shadow-tier1']"
  >
    <div class="absolute inset-x-0 top-0 h-1.5 bg-(--tone)" />
    <div class="flex min-w-0 flex-col items-start gap-1.5">
      <span class="truncate text-[22px] font-bold leading-tight text-(--tone-strong)">{{ counter.name }}</span>
      <StatusBadge :status="ticket?.status ?? null" />
      <span class="max-w-full truncate text-[14px] font-semibold text-ink-soft">
        {{ counter.description || counter.serviceName }}
      </span>
    </div>
    <div class="num shrink-0 text-[60px] leading-none tracking-tight" :class="ticket ? 'text-ink' : 'text-muted/40'">
      {{ ticket?.code ?? '—' }}
    </div>
  </article>
</template>
