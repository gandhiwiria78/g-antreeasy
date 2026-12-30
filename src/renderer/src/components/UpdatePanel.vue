<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { CircleAlert, CircleCheck, Download, RefreshCw } from 'lucide-vue-next'
import type { UpdateStatus } from '@shared/update'

const status = ref<UpdateStatus | null>(null)
const checking = ref(false)
const error = ref<string | null>(null)
let off: (() => void) | null = null

onMounted(async () => {
  off = window.api.update.onStatus((s) => (status.value = s))
  status.value = await window.api.update.status()
})
onBeforeUnmount(() => off?.())

const busy = computed(() => checking.value || ['checking', 'downloading'].includes(status.value?.state ?? ''))
const canCheck = computed(() => !!status.value && status.value.state !== 'disabled' && !busy.value && status.value.state !== 'downloaded')

async function check(): Promise<void> {
  checking.value = true
  try {
    status.value = await window.api.update.check()
  } finally {
    checking.value = false
  }
}

async function install(): Promise<void> {
  error.value = null
  try {
    await window.api.update.install()
  } catch (err) {
    error.value = (err as Error).message
  }
}

const summary = computed(() => {
  const s = status.value
  if (!s) return ''
  switch (s.state) {
    case 'checking':
      return 'Mencari pembaruan…'
    case 'none':
      return 'Sudah versi terbaru.'
    case 'downloading':
      return `Mengunduh versi ${s.next ?? ''}… ${s.percent ?? 0}%`
    case 'downloaded':
      return `Versi ${s.next} siap dipasang.`
    default:
      return s.message ?? ''
  }
})
</script>

<template>
  <section class="card p-6">
    <h2 class="mb-1 flex items-center gap-2 text-[18px] font-semibold"><Download :size="20" class="text-brand" /> Pembaruan aplikasi</h2>
    <p class="mb-4 text-[14px] text-ink-soft">
      Pembaruan diunduh otomatis dari PC server dan dipasang saat aplikasi ditutup (akhir hari). Layar tidak pernah dimatikan sendiri.
    </p>

    <template v-if="status">
      <div class="flex flex-wrap items-center gap-x-6 gap-y-1 text-[14px]">
        <span>Versi terpasang: <strong class="num">{{ status.current }}</strong></span>
        <span v-if="status.feedUrl" class="text-ink-soft">Sumber: <span class="select-text">{{ status.feedUrl }}</span></span>
        <span v-if="status.serving" class="font-semibold text-brand">PC ini menyajikan pembaruan ke PC lain</span>
      </div>

      <div v-if="status.state === 'downloading'" class="mt-3 h-2 overflow-hidden rounded-full bg-waiting-tint">
        <div class="h-full bg-brand transition-all" :style="{ width: `${status.percent ?? 0}%` }" />
      </div>

      <div class="mt-4 flex flex-wrap items-center gap-4">
        <button v-if="status.state === 'downloaded'" type="button" class="btn btn-primary" @click="install">
          <Download :size="18" /> Pasang sekarang &amp; mulai ulang
        </button>
        <button v-else type="button" class="btn btn-outline text-brand" :disabled="!canCheck" @click="check">
          <RefreshCw :size="18" :class="{ 'animate-spin': busy }" /> Cari pembaruan
        </button>
        <span
          v-if="summary"
          class="flex items-center gap-1.5 text-[14px] font-semibold"
          :class="status.state === 'error' ? 'text-skipped' : status.state === 'disabled' ? 'text-muted' : 'text-serving'"
        >
          <CircleAlert v-if="status.state === 'error'" :size="18" />
          <CircleCheck v-else-if="status.state === 'none' || status.state === 'downloaded'" :size="18" />
          {{ summary }}
        </span>
        <span v-if="error" class="text-[14px] font-semibold text-skipped">{{ error }}</span>
      </div>
      <p v-if="status.state === 'downloaded'" class="mt-3 text-[13px] text-ink-soft">
        Memasang akan menutup aplikasi sebentar. Di PC server, semua loket terputus beberapa menit — lakukan di luar jam layanan.
      </p>
    </template>
  </section>
</template>
