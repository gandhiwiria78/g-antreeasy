<script setup lang="ts">
import { computed } from 'vue'
import { Megaphone } from 'lucide-vue-next'

const props = defineProps<{ text: string }>()

// Teks diulang dua kali agar animasi -50% tersambung mulus.
const ticker = computed(() => props.text.trim())
const duration = computed(() => `${Math.max(20, ticker.value.length * 0.35)}s`)
</script>

<template>
  <div v-if="ticker" class="flex h-14 min-w-0 items-center gap-4 overflow-hidden rounded-full bg-white/60 pl-2 ring-1 ring-white/50">
    <span class="flex shrink-0 items-center gap-2 rounded-full bg-called px-4 py-2 text-[15px] font-bold uppercase tracking-wider text-white">
      <Megaphone :size="18" /> Info
    </span>
    <div class="relative min-w-0 flex-1 overflow-hidden">
      <div class="flex w-max animate-marquee whitespace-nowrap text-[22px] font-semibold text-ink" :style="{ '--marquee-duration': duration }">
        <span class="pr-24">{{ ticker }}</span>
        <span class="pr-24" aria-hidden="true">{{ ticker }}</span>
      </div>
    </div>
  </div>
</template>
