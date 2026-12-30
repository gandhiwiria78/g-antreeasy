<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { CircleAlert, CircleCheck, Download, RotateCcw } from 'lucide-vue-next'
import { formatMinutes, validateRange, type Report } from '@shared/report'
import { serviceTone } from '@shared/queue'

const pad = (n: number): string => String(n).padStart(2, '0')
const toDay = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const daysAgo = (n: number): string => toDay(new Date(Date.now() - n * 86_400_000))

const range = reactive({ from: toDay(new Date()), to: toDay(new Date()) })
const report = ref<Report | null>(null)
const loading = ref(false)
const error = ref<string | null>(null)
const notice = ref<{ ok: boolean; text: string } | null>(null)
const confirmingReset = ref(false)

const rangeError = computed(() => validateRange(range))

const PRESETS = [
  { label: 'Hari ini', from: () => daysAgo(0) },
  { label: '7 hari', from: () => daysAgo(6) },
  { label: '30 hari', from: () => daysAgo(29) }
]
function preset(from: () => string): void {
  range.from = from()
  range.to = toDay(new Date())
}

async function load(): Promise<void> {
  if (rangeError.value) return
  loading.value = true
  try {
    report.value = await window.api.admin.report({ ...range })
    error.value = null
  } catch (err) {
    error.value = (err as Error).message
  } finally {
    loading.value = false
  }
}

async function exportCsv(): Promise<void> {
  notice.value = null
  try {
    const csv = await window.api.admin.exportCsv({ ...range })
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `antrian-${range.from}_${range.to}.csv`
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
    notice.value = { ok: true, text: 'CSV diunduh. Buka dengan Excel (pemisah titik-koma).' }
  } catch (err) {
    notice.value = { ok: false, text: (err as Error).message }
  }
}

async function resetToday(): Promise<void> {
  confirmingReset.value = false
  try {
    const n = await window.api.admin.resetToday()
    notice.value = { ok: true, text: n ? `${n} tiket dihapus, nomor mulai dari 1 lagi.` : 'Tidak ada antrean hari ini.' }
    await load()
  } catch (err) {
    notice.value = { ok: false, text: (err as Error).message }
  }
}

watch(range, () => void load())
onMounted(load)
</script>

<template>
  <section class="card p-5">
    <div class="mb-4 flex flex-wrap items-end justify-between gap-4">
      <div>
        <div class="text-[13px] font-bold uppercase tracking-wider text-muted">Laporan antrean</div>
        <p class="text-[14px] text-ink-soft">Tunggu = ambil nomor sampai dipanggil. Layanan = mulai dilayani sampai selesai.</p>
      </div>
      <div class="flex flex-wrap items-end gap-3">
        <button v-for="p in PRESETS" :key="p.label" type="button" class="btn btn-ghost px-3 py-2 text-[14px]" @click="preset(p.from)">
          {{ p.label }}
        </button>
        <label class="flex flex-col gap-1 text-[12px] font-semibold text-ink-soft">
          Dari <input v-model="range.from" type="date" class="field w-[160px] py-1.5" />
        </label>
        <label class="flex flex-col gap-1 text-[12px] font-semibold text-ink-soft">
          Sampai <input v-model="range.to" type="date" class="field w-[160px] py-1.5" />
        </label>
        <button type="button" class="btn btn-outline text-brand" :disabled="!!rangeError" @click="exportCsv">
          <Download :size="18" /> Ekspor CSV
        </button>
      </div>
    </div>

    <p v-if="rangeError" class="mb-3 text-[14px] font-semibold text-skipped">{{ rangeError }}</p>
    <p v-else-if="error" class="mb-3 text-[14px] font-semibold text-skipped">{{ error }}</p>

    <template v-if="report">
      <div class="mb-5 grid grid-cols-4 gap-3">
        <div class="rounded-btn bg-canvas p-3"><div class="num text-[32px] leading-none">{{ report.totals.total }}</div><div class="text-[13px] text-ink-soft">Tiket diambil</div></div>
        <div class="rounded-btn bg-canvas p-3"><div class="num text-[32px] leading-none text-serving">{{ report.totals.done }}</div><div class="text-[13px] text-ink-soft">Selesai</div></div>
        <div class="rounded-btn bg-canvas p-3"><div class="num text-[32px] leading-none text-skipped">{{ report.totals.missed }}</div><div class="text-[13px] text-ink-soft">Dilewati / batal</div></div>
        <div class="rounded-btn bg-canvas p-3"><div class="num text-[32px] leading-none">{{ report.totals.open }}</div><div class="text-[13px] text-ink-soft">Belum selesai</div></div>
      </div>

      <table class="w-full text-left text-[14px]">
        <thead class="text-[12px] uppercase tracking-wider text-muted">
          <tr><th class="py-2">Layanan</th><th class="text-right">Tiket</th><th class="text-right">Selesai</th><th class="text-right">Lewat/batal</th><th class="text-right">Rata² tunggu</th><th class="text-right">Rata² layanan</th></tr>
        </thead>
        <tbody class="divide-y divide-line">
          <tr v-for="s in report.services" :key="s.serviceId">
            <td class="py-2.5 font-semibold" :class="serviceTone(s.prefix)"><span class="num mr-2 text-(--tone)">{{ s.prefix }}</span>{{ s.name }}</td>
            <td class="num text-right">{{ s.total }}</td>
            <td class="num text-right">{{ s.done }}</td>
            <td class="num text-right">{{ s.missed }}</td>
            <td class="text-right">{{ formatMinutes(s.avgWaitMin) }}</td>
            <td class="text-right">{{ formatMinutes(s.avgServiceMin) }}</td>
          </tr>
        </tbody>
      </table>

      <table class="mt-5 w-full text-left text-[14px]">
        <thead class="text-[12px] uppercase tracking-wider text-muted">
          <tr><th class="py-2">Loket</th><th>Layanan</th><th class="text-right">Selesai dilayani</th><th class="text-right">Rata² layanan</th></tr>
        </thead>
        <tbody class="divide-y divide-line">
          <tr v-for="c in report.counters" :key="c.counterId">
            <td class="py-2.5 font-semibold">{{ c.name }}</td>
            <td class="text-ink-soft">{{ c.serviceName }}</td>
            <td class="num text-right">{{ c.done }}</td>
            <td class="text-right">{{ formatMinutes(c.avgServiceMin) }}</td>
          </tr>
        </tbody>
      </table>

      <table v-if="report.operators.length" class="mt-5 w-full text-left text-[14px]">
        <thead class="text-[12px] uppercase tracking-wider text-muted">
          <tr><th class="py-2">Petugas</th><th class="text-right">Selesai dilayani</th><th class="text-right">Rata² layanan</th></tr>
        </thead>
        <tbody class="divide-y divide-line">
          <tr v-for="o in report.operators" :key="o.userId">
            <td class="py-2.5 font-semibold">{{ o.fullName }}</td>
            <td class="num text-right">{{ o.done }}</td>
            <td class="text-right">{{ formatMinutes(o.avgServiceMin) }}</td>
          </tr>
        </tbody>
      </table>
    </template>
    <p v-else-if="loading" class="text-[14px] text-muted">Memuat laporan…</p>

    <div class="mt-6 flex flex-wrap items-center gap-4 border-t border-line pt-4">
      <button v-if="!confirmingReset" type="button" class="btn btn-outline text-skipped" @click="confirmingReset = true">
        <RotateCcw :size="18" /> Reset antrean hari ini
      </button>
      <template v-else>
        <span class="text-[14px] font-semibold text-skipped">
          Semua tiket dan riwayat panggilan hari ini akan dihapus (termasuk dari laporan) dan nomor kembali mulai dari 1. Lanjutkan?
        </span>
        <button type="button" class="btn btn-primary bg-skipped" @click="resetToday">Ya, reset</button>
        <button type="button" class="btn btn-ghost" @click="confirmingReset = false">Batal</button>
      </template>
      <span v-if="notice" class="flex items-center gap-1.5 text-[14px] font-semibold" :class="notice.ok ? 'text-serving' : 'text-skipped'">
        <CircleCheck v-if="notice.ok" :size="18" /><CircleAlert v-else :size="18" />{{ notice.text }}
      </span>
    </div>
  </section>
</template>
