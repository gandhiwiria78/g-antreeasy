<script setup lang="ts">
// Template struk thermal. Dimuat di jendela tersembunyi; main mengirim isi struk lewat
// print.onRender, halaman menggambar lalu melaporkan tinggi agar panjang kertas sepas isi.
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import type { PaperWidth, TicketPrintJob } from '@shared/types'
import { formatShortDate, formatShortTime, OFFICE_TZ_LABEL } from '@renderer/lib/format'

const job = ref<TicketPrintJob | null>(null)
const paper = ref<PaperWidth>(58)
const root = ref<HTMLElement | null>(null)

// Area cetak efektif: 58 mm → ±48 mm, 80 mm → ±72 mm. Ukuran huruf ikut diperbesar di 80 mm.
const scale = computed(() => (paper.value === 80 ? 1.35 : 1))
const pt = (size: number): string => `${(size * scale.value).toFixed(1)}pt`
const padX = computed(() => (paper.value === 80 ? '4mm' : '5mm'))

let off: (() => void) | null = null
onMounted(() => {
  document.documentElement.classList.add('print-mode')
  off = window.api.print.onRender(async (id, next, width) => {
    job.value = next
    paper.value = width
    await nextTick()
    await document.fonts.ready
    // Logo harus sudah tergambar sebelum tinggi struk diukur.
    await Promise.all([...(root.value?.querySelectorAll('img') ?? [])].map((img) => img.decode().catch(() => undefined)))
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
    window.api.print.rendered(id, root.value?.getBoundingClientRect().height ?? 0)
  })
  window.api.print.ready()
})
onBeforeUnmount(() => off?.())
</script>

<template>
  <div
    v-if="job"
    ref="root"
    class="ticket"
    :style="{ width: `${paper}mm`, padding: `3mm ${padX} 8mm` }"
  >
    <img v-if="job.logo" :src="job.logo" alt="" class="logo" :style="{ height: paper === 80 ? '16mm' : '13mm' }" />
    <div class="center bold upper" :style="{ fontSize: pt(11), lineHeight: 1.2 }">{{ job.orgName }}</div>
    <div v-if="job.orgSubtitle" class="center" :style="{ fontSize: pt(7.5), marginTop: '0.5mm' }">{{ job.orgSubtitle }}</div>

    <div class="rule" />

    <div class="center upper bold" :style="{ fontSize: pt(7), letterSpacing: '0.2em' }">Nomor antrean</div>
    <div class="center number" :style="{ fontSize: pt(44) }">{{ job.code }}</div>
    <div class="center bold" :style="{ fontSize: pt(11) }">{{ job.serviceName }}</div>

    <div class="rule" />

    <div class="row" :style="{ fontSize: pt(8.5) }">
      <span>Di depan Anda</span><span class="bold">{{ job.ahead }} orang</span>
    </div>
    <div class="row" :style="{ fontSize: pt(8.5) }">
      <span>Tanggal</span><span class="bold">{{ formatShortDate(job.createdAt) }}</span>
    </div>
    <div class="row" :style="{ fontSize: pt(8.5) }">
      <span>Jam</span><span class="bold">{{ formatShortTime(job.createdAt) }} {{ OFFICE_TZ_LABEL }}</span>
    </div>

    <div class="rule" />

    <div class="center" :style="{ fontSize: pt(7.5), lineHeight: 1.35 }">
      Mohon menunggu hingga nomor Anda dipanggil dan ditampilkan di layar. Terima kasih.
    </div>
  </div>
</template>

<style>
/* Printer thermal hanya hitam: tanpa warna latar, tanpa abu-abu tipis. */
html.print-mode,
html.print-mode body {
  background: #fff !important;
  margin: 0;
}
</style>

<style scoped>
.ticket {
  box-sizing: border-box;
  color: #000;
  font-family: var(--font-sans);
  -webkit-print-color-adjust: exact;
}
.center {
  text-align: center;
}
/* Printer thermal hanya hitam: logo berwarna diubah ke hitam-putih kontras tinggi. */
.logo {
  display: block;
  margin: 0 auto 1.5mm;
  object-fit: contain;
  filter: grayscale(1) contrast(1.6);
}
.bold {
  font-weight: 700;
}
.upper {
  text-transform: uppercase;
}
.number {
  font-family: var(--font-display);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  line-height: 1.05;
  letter-spacing: -0.02em;
  margin: 0.5mm 0 1mm;
}
.rule {
  border-top: 1px dashed #000;
  margin: 2.5mm 0;
}
.row {
  display: flex;
  justify-content: space-between;
  gap: 2mm;
  margin-top: 0.8mm;
  white-space: nowrap;
}
</style>
