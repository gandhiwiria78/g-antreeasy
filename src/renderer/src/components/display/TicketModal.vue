<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { CircleAlert, LoaderCircle, Printer, TicketCheck } from 'lucide-vue-next'
import { serviceTone, type QueueEvent } from '@shared/queue'
import { formatTime, OFFICE_TZ_LABEL } from '@renderer/lib/format'

/**
 * printing → struk sedang dicetak; printed → silakan ambil; none → PC ini tanpa printer
 * (anggota diminta mengingat nomor); failed → nomor tetap sah, struk gagal keluar.
 */
export type PrintState = 'printing' | 'printed' | 'none' | 'failed'

export type TicketModalState =
  | { kind: 'ok'; event: QueueEvent; ahead: number; print: PrintState; printError?: string }
  | { kind: 'error'; message: string }
  | null

const props = defineProps<{ state: TicketModalState; orgName: string }>()
const emit = defineEmits<{ close: [] }>()

// Gagal cetak ditampilkan lebih lama agar anggota sempat mencatat/memotret nomornya.
const closeMs = computed(() => {
  const s = props.state
  if (!s) return 0
  if (s.kind === 'error' || s.print === 'failed') return 9000
  if (s.print === 'none') return 7000
  return 4500
})
const waiting = computed(() => props.state?.kind === 'ok' && props.state.print === 'printing')

const progress = ref(false)
let timer: ReturnType<typeof setTimeout> | null = null

// Hitung mundur dimulai setelah pencetakan selesai.
watch(
  () => [props.state, waiting.value] as const,
  ([state, isWaiting]) => {
    if (timer) clearTimeout(timer)
    progress.value = false
    if (!state || isWaiting) return
    requestAnimationFrame(() => requestAnimationFrame(() => (progress.value = true)))
    timer = setTimeout(() => emit('close'), closeMs.value)
  }
)
onBeforeUnmount(() => timer && clearTimeout(timer))

function onBackdrop(): void {
  if (!waiting.value) emit('close')
}
</script>

<template>
  <Transition
    enter-active-class="transition duration-200"
    leave-active-class="transition duration-200"
    enter-from-class="opacity-0"
    leave-to-class="opacity-0"
  >
    <div v-if="state" class="absolute inset-0 z-50 flex items-center justify-center bg-ink/60 backdrop-blur-sm" @click="onBackdrop">
      <div class="flex w-[680px] flex-col items-center rounded-3xl bg-card p-12 text-center shadow-tier2">
        <template v-if="state.kind === 'ok'">
          <div
            class="mb-5 flex size-24 items-center justify-center rounded-full"
            :class="state.print === 'failed' ? 'bg-called-tint text-called' : 'bg-brand-tint text-brand'"
          >
            <LoaderCircle v-if="state.print === 'printing'" :size="52" class="animate-spin" />
            <CircleAlert v-else-if="state.print === 'failed'" :size="52" />
            <TicketCheck v-else-if="state.print === 'none'" :size="52" />
            <Printer v-else :size="52" />
          </div>

          <template v-if="state.print === 'printing'">
            <div class="text-[15px] font-bold uppercase tracking-[0.2em] text-brand">Nomor berhasil dibuat</div>
            <div class="mt-1 text-[34px] font-bold text-ink">Mencetak tiket…</div>
          </template>
          <template v-else-if="state.print === 'printed'">
            <div class="text-[15px] font-bold uppercase tracking-[0.2em] text-brand">Tiket berhasil dicetak</div>
            <div class="mt-1 text-[34px] font-bold text-ink">Silakan ambil tiket Anda</div>
          </template>
          <template v-else-if="state.print === 'none'">
            <div class="text-[15px] font-bold uppercase tracking-[0.2em] text-brand">Nomor berhasil dibuat</div>
            <div class="mt-1 text-[34px] font-bold text-ink">Mohon ingat nomor Anda</div>
          </template>
          <template v-else>
            <div class="text-[15px] font-bold uppercase tracking-[0.2em] text-called">Struk gagal dicetak</div>
            <div class="mt-1 text-[32px] font-bold leading-tight text-ink">Nomor Anda tetap terdaftar — mohon ingat nomor ini</div>
          </template>

          <div class="my-8 w-full rounded-2xl bg-canvas p-7" :class="serviceTone(state.event.service.prefix)">
            <div class="text-[14px] font-bold uppercase tracking-wider text-muted">{{ orgName }}</div>
            <div class="num my-1 text-[110px] leading-none tracking-tight text-(--tone)">{{ state.event.ticket.code }}</div>
            <div class="text-[22px] font-bold text-ink">{{ state.event.service.name }}</div>
            <div class="mt-5 flex justify-between border-t border-dashed border-line pt-4 text-[17px] text-ink-soft">
              <span>Waktu: <strong class="num text-ink">{{ formatTime(state.event.ticket.createdAt) }} {{ OFFICE_TZ_LABEL }}</strong></span>
              <span>Di depan Anda: <strong class="text-ink">{{ state.ahead }} orang</strong></span>
            </div>
          </div>

          <div v-if="state.print === 'failed'" class="text-[18px] text-ink-soft">
            Silakan beri tahu petugas bahwa printer tiket bermasalah.
            <span class="mt-1 block text-[14px] text-muted">{{ state.printError }}</span>
          </div>
          <div v-else class="text-[18px] text-ink-soft">Harap menunggu nomor Anda dipanggil di layar ini.</div>
        </template>

        <template v-else>
          <div class="mb-5 flex size-24 items-center justify-center rounded-full bg-skipped-tint text-skipped">
            <CircleAlert :size="52" />
          </div>
          <div class="text-[34px] font-bold text-ink">Maaf, nomor belum bisa dibuat</div>
          <div class="mt-3 text-[20px] text-ink-soft">{{ state.message }}</div>
          <div class="mt-2 text-[18px] text-muted">Silakan coba lagi atau hubungi petugas.</div>
        </template>

        <div class="mt-8 h-2 w-full overflow-hidden rounded-full bg-waiting-tint">
          <div
            class="h-full rounded-full bg-brand transition-[width] ease-linear"
            :style="{ width: progress ? '100%' : '0%', transitionDuration: progress ? `${closeMs}ms` : '0ms' }"
          />
        </div>
        <div class="mt-2 text-[14px] text-muted">{{ waiting ? 'Mohon tunggu…' : 'Sentuh di mana saja untuk menutup' }}</div>
      </div>
    </div>
  </Transition>
</template>
