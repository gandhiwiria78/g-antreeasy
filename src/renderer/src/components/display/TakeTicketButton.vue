<script setup lang="ts">
import { computed } from 'vue'
import { HandCoins, Headset, Ticket, Wallet } from 'lucide-vue-next'
import { serviceTone, type ServiceQueueState } from '@shared/queue'

const props = defineProps<{ service: ServiceQueueState; disabled: boolean }>()
defineEmits<{ take: [] }>()

const ICONS: Record<string, typeof Ticket> = { kasir: Wallet, 'customer-service': HandCoins, cs: Headset }
const icon = computed(() => ICONS[props.service.audioKey] ?? Ticket)
</script>

<template>
  <button
    type="button"
    class="group relative flex shrink-0 cursor-pointer flex-col gap-2 overflow-hidden rounded-card bg-linear-to-br from-(--tone) to-(--tone-strong) p-4 text-left text-white shadow-tier2 transition-transform duration-150 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-60 disabled:active:scale-100"
    :class="serviceTone(service.prefix)"
    :disabled="disabled"
    @click="$emit('take')"
  >
    <div class="pointer-events-none absolute -right-10 -bottom-10 size-48 rounded-full bg-white/10 blur-2xl" />
    <div class="relative flex items-start justify-between gap-3">
      <div class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-white/20 shadow-inner">
        <component :is="icon" :size="22" />
      </div>
      <span class="truncate rounded-full bg-white/20 px-3 py-1 text-[13px] font-bold uppercase tracking-wider">
        {{ service.name }}
      </span>
    </div>
    <div class="relative">
      <div class="text-[22px] font-bold uppercase leading-tight tracking-tight">Ambil antrean {{ service.code }}</div>
      <div class="truncate text-[14px] text-white/90">{{ service.description || service.name }}</div>
    </div>
    <div class="relative flex flex-wrap items-center gap-2">
      <span class="rounded-full bg-white px-3 py-0.5 text-[13px] font-bold text-(--tone-strong) shadow-sm">
        Nomor berikutnya: <span class="num">{{ service.nextCode }}</span>
      </span>
      <span class="rounded-full bg-white/20 px-3 py-0.5 text-[13px] font-bold">{{ service.waiting }} orang menunggu</span>
    </div>
  </button>
</template>
