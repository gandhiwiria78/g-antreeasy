<script setup lang="ts">
import { CircleAlert, X } from 'lucide-vue-next'

defineProps<{ title: string; saving: boolean; error: string | null }>()
defineEmits<{ close: []; save: [] }>()
</script>

<template>
  <div class="fixed inset-0 z-[90] flex items-center justify-center bg-ink/60 backdrop-blur-sm" @click.self="$emit('close')">
    <form class="w-[560px] max-w-[calc(100vw-32px)] rounded-3xl bg-card p-7 shadow-tier2" @submit.prevent="$emit('save')">
      <div class="mb-5 flex items-center justify-between gap-4">
        <h2 class="truncate text-[20px] font-bold">{{ title }}</h2>
        <button type="button" class="btn btn-ghost px-2.5" aria-label="Tutup" @click="$emit('close')"><X :size="20" /></button>
      </div>

      <slot />

      <div class="mt-6 flex items-center justify-end gap-3">
        <span v-if="error" class="mr-auto flex items-center gap-1.5 text-[14px] font-semibold text-skipped">
          <CircleAlert :size="18" class="shrink-0" />{{ error }}
        </span>
        <button type="button" class="btn btn-ghost" @click="$emit('close')">Batal</button>
        <button type="submit" class="btn btn-primary" :disabled="saving || !!error">{{ saving ? 'Menyimpan…' : 'Simpan' }}</button>
      </div>
    </form>
  </div>
</template>
