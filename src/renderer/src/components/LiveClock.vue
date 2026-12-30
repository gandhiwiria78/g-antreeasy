<script setup lang="ts">
import { useNow } from '@renderer/composables/useNow'
import { formatDate, formatTime } from '@renderer/lib/format'

withDefaults(defineProps<{ size?: 'md' | 'lg' }>(), { size: 'md' })
const now = useNow()
</script>

<template>
  <div class="text-right leading-none">
    <div class="num tracking-tight text-ink" :class="size === 'lg' ? 'text-[40px]' : 'text-[26px]'">
      {{ formatTime(now) }}
    </div>
    <div class="mt-1.5 font-semibold text-muted" :class="size === 'lg' ? 'text-[13px]' : 'text-[12px]'">
      {{ formatDate(now) }}
    </div>
  </div>
</template>
