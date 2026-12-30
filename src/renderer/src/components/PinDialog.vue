<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Delete, KeyRound } from 'lucide-vue-next'
import { pinDialogOpen } from '@renderer/composables/useSetupAccess'

const MAX = 8
const pin = ref('')
const message = ref('')
const shake = ref(false)
const checking = ref(false)

// Dialog tertutup sendiri bila dibiarkan (layar publik tidak boleh tertahan di dialog PIN).
let idle: ReturnType<typeof setTimeout> | null = null
function touch(): void {
  if (idle) clearTimeout(idle)
  idle = setTimeout(close, 30_000)
}

watch(pinDialogOpen, (open) => {
  pin.value = ''
  message.value = ''
  if (open) touch()
  else if (idle) clearTimeout(idle)
})

function close(): void {
  pinDialogOpen.value = false
}

function press(digit: string): void {
  touch()
  message.value = ''
  if (pin.value.length < MAX) pin.value += digit
}

function backspace(): void {
  touch()
  pin.value = pin.value.slice(0, -1)
}

async function submit(): Promise<void> {
  if (pin.value.length < 4 || checking.value) return
  checking.value = true
  const result = await window.api.app.unlockSetup(pin.value)
  checking.value = false
  if (result === 'ok') return close()
  pin.value = ''
  message.value = result === 'locked' ? 'Terlalu banyak percobaan. Coba lagi 1 menit lagi.' : 'PIN salah.'
  shake.value = true
  setTimeout(() => (shake.value = false), 400)
}

function onKey(e: KeyboardEvent): void {
  if (!pinDialogOpen.value) return
  if (/^\d$/.test(e.key)) press(e.key)
  else if (e.key === 'Backspace') backspace()
  else if (e.key === 'Enter') void submit()
  else if (e.key === 'Escape') close()
  else return
  e.preventDefault()
  e.stopPropagation()
}

let off: (() => void) | null = null
onMounted(() => {
  off = window.api.app.onSetupRequested(() => (pinDialogOpen.value = true))
  window.addEventListener('keydown', onKey, true)
})
onBeforeUnmount(() => {
  off?.()
  window.removeEventListener('keydown', onKey, true)
})

const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9']
</script>

<template>
  <div v-if="pinDialogOpen" class="fixed inset-0 z-[100] flex items-center justify-center bg-ink/70 backdrop-blur-sm" @click.self="close">
    <div class="w-[380px] rounded-3xl bg-card p-8 shadow-tier2" :class="{ shake }">
      <div class="flex flex-col items-center text-center">
        <div class="mb-3 flex size-14 items-center justify-center rounded-full bg-brand-tint text-brand"><KeyRound :size="28" /></div>
        <div class="text-[22px] font-bold">PIN admin</div>
        <div class="text-[14px] text-ink-soft">Masukkan PIN untuk membuka pengaturan</div>
      </div>

      <div class="my-6 flex justify-center gap-3">
        <span
          v-for="i in Math.max(4, pin.length)"
          :key="i"
          class="size-4 rounded-full border-2 border-brand"
          :class="i <= pin.length ? 'bg-brand' : 'bg-transparent'"
        />
      </div>
      <div class="mb-3 h-5 text-center text-[14px] font-semibold text-skipped">{{ message }}</div>

      <div class="grid grid-cols-3 gap-3">
        <button v-for="k in keys" :key="k" type="button" class="pin-key" @click="press(k)">{{ k }}</button>
        <button type="button" class="pin-key text-[15px] text-ink-soft" @click="close">Batal</button>
        <button type="button" class="pin-key" @click="press('0')">0</button>
        <button type="button" class="pin-key text-ink-soft" aria-label="Hapus" @click="backspace"><Delete :size="26" /></button>
      </div>
      <button type="button" class="btn btn-primary mt-4 h-14 w-full text-[18px]" :disabled="pin.length < 4 || checking" @click="submit">
        Buka pengaturan
      </button>
    </div>
  </div>
</template>

<style scoped>
.pin-key {
  display: flex;
  height: 64px;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-btn);
  background: var(--color-canvas);
  border: 1px solid var(--color-line);
  font-family: var(--font-display);
  font-size: 28px;
  font-weight: 700;
  cursor: pointer;
  transition: background-color 0.1s, transform 0.1s;
}
.pin-key:active {
  transform: scale(0.96);
  background: var(--color-brand-tint);
}
.shake {
  animation: shake 0.35s;
}
@keyframes shake {
  0%,
  100% {
    transform: translateX(0);
  }
  25% {
    transform: translateX(-10px);
  }
  75% {
    transform: translateX(10px);
  }
}
</style>
