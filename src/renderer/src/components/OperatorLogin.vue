<script setup lang="ts">
import { ref } from 'vue'
import { CircleAlert, LogIn, UserRound } from 'lucide-vue-next'
import type { Operator } from '@shared/users'

defineProps<{ counterName: string | null }>()
const emit = defineEmits<{ loggedIn: [operator: Operator] }>()

const username = ref('')
const password = ref('')
const busy = ref(false)
const error = ref<string | null>(null)

async function submit(): Promise<void> {
  if (busy.value || !username.value.trim() || !password.value) return
  busy.value = true
  error.value = null
  try {
    emit('loggedIn', await window.api.operator.login(username.value, password.value))
    password.value = ''
  } catch (err) {
    error.value = (err as Error).message
    password.value = ''
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="absolute inset-0 z-[80] flex items-center justify-center bg-canvas/95 backdrop-blur-sm">
    <form class="card w-[420px] p-8" @submit.prevent="submit">
      <div class="mb-6 flex flex-col items-center text-center">
        <div class="mb-3 flex size-14 items-center justify-center rounded-full bg-brand-tint text-brand"><UserRound :size="28" /></div>
        <div class="text-[22px] font-bold">Masuk petugas</div>
        <div v-if="counterName" class="text-[14px] text-ink-soft">{{ counterName }}</div>
      </div>

      <label class="mb-4 flex flex-col gap-1.5 text-[13px] font-semibold text-ink-soft">
        Nama pengguna
        <input v-model="username" class="field" autocomplete="username" autofocus />
      </label>
      <label class="mb-4 flex flex-col gap-1.5 text-[13px] font-semibold text-ink-soft">
        Kata sandi
        <input v-model="password" type="password" class="field" autocomplete="current-password" />
      </label>

      <p v-if="error" class="mb-4 flex items-center gap-1.5 text-[14px] font-semibold text-skipped">
        <CircleAlert :size="18" class="shrink-0" />{{ error }}
      </p>
      <button type="submit" class="btn btn-primary h-14 w-full text-[18px]" :disabled="busy || !username.trim() || !password">
        <LogIn :size="20" /> {{ busy ? 'Memeriksa…' : 'Masuk' }}
      </button>
    </form>
  </div>
</template>
