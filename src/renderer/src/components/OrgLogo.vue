<script setup lang="ts">
// Logo CU dalam kotak persegi: logo unggahan di latar putih, atau ikon bawaan bila belum ada.
import { Landmark } from 'lucide-vue-next'

defineProps<{ logo: string | null; size: number; iconSize: number; radius?: string }>()
</script>

<template>
  <div
    class="flex shrink-0 items-center justify-center overflow-hidden shadow-sm"
    :class="logo ? 'bg-white' : 'bg-brand text-white'"
    :style="{ width: `${size}px`, height: `${size}px`, borderRadius: radius ?? '0.75rem' }"
  >
    <img v-if="logo" :src="logo" alt="" class="size-full object-contain p-[8%]" draggable="false" />
    <Landmark v-else :size="iconSize" />
  </div>
</template>
