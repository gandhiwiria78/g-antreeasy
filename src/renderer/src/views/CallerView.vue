<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import {
  CircleAlert,
  CircleCheck,
  History,
  LogOut,
  Megaphone,
  Repeat,
  SkipForward,
  UserCheck,
  Users,
  WifiOff
} from 'lucide-vue-next'
import AppTopBar from '@renderer/components/AppTopBar.vue'
import OperatorLogin from '@renderer/components/OperatorLogin.vue'
import type { Operator } from '@shared/users'
import StatusBadge from '@renderer/components/StatusBadge.vue'
import { useNow } from '@renderer/composables/useNow'
import { formatElapsed, formatShortTime, formatTime } from '@renderer/lib/format'
import { useAppStore } from '@renderer/stores/app'
import { useQueueStore } from '@renderer/stores/queue'
import { serviceTone, type QueueEvent, type Ticket } from '@shared/queue'

const queue = useQueueStore()
const { snapshot, online } = storeToRefs(queue)
const { config, dbStatus } = storeToRefs(useAppStore())
const now = useNow()

const counter = computed(() => snapshot.value?.counters.find((c) => c.id === config.value?.counterId) ?? null)
const service = computed(() => snapshot.value?.services.find((s) => s.id === counter.value?.serviceId) ?? null)
const active = computed(() => counter.value?.active ?? null)
const tone = computed(() => serviceTone(service.value?.prefix ?? 'A'))
const myCalls = computed(() => snapshot.value?.recentCalls.filter((r) => r.counterId === counter.value?.id) ?? [])
const callCount = computed(() => myCalls.value.find((r) => r.ticketId === active.value?.id)?.callCount ?? 1)
const elapsed = computed(() => {
  const from = active.value?.servedAt ?? active.value?.calledAt
  return from ? formatElapsed(from, now.value) : null
})

// --- Tiket dilewati (bisa dipanggil lagi) -----------------------------------
const skipped = ref<Ticket[]>([])
async function loadSkipped(): Promise<void> {
  try {
    skipped.value = await window.api.queue.skipped()
  } catch {
    skipped.value = []
  }
}
// Loket lain di layanan yang sama bisa melewati / memanggil tiket: muat ulang tiap ada event.
watch([() => queue.lastEvent, online], loadSkipped)

// --- Aksi -------------------------------------------------------------------
type Feedback = { tone: 'ok' | 'info' | 'error'; text: string }
const busy = ref(false)
const feedback = ref<Feedback | null>(null)
const confirmSkip = ref(false)
let feedbackTimer: ReturnType<typeof setTimeout> | null = null

function say(f: Feedback): void {
  feedback.value = f
  if (feedbackTimer) clearTimeout(feedbackTimer)
  feedbackTimer = setTimeout(() => (feedback.value = null), 5000)
}

async function run(action: () => Promise<QueueEvent | null>, done: (e: QueueEvent | null) => Feedback): Promise<void> {
  if (busy.value) return
  busy.value = true
  confirmSkip.value = false
  try {
    say(done(await action()))
  } catch (err) {
    say({ tone: 'error', text: (err as Error).message })
    void loadOperator() // akun mungkin baru dinonaktifkan
  } finally {
    busy.value = false
    await Promise.all([queue.refresh(), loadSkipped()])
  }
}

// --- Login petugas ----------------------------------------------------------
const operator = ref<Operator | null>(null)
const loginRequired = ref(false)
const needLogin = computed(() => loginRequired.value && !operator.value)

async function loadOperator(): Promise<void> {
  try {
    const status = await window.api.operator.status()
    loginRequired.value = status.required
    operator.value = status.operator
  } catch {
    /* tetap pakai status terakhir */
  }
}
async function logout(): Promise<void> {
  await window.api.operator.logout()
  confirmSkip.value = false
  await loadOperator()
}
watch(online, (up) => up && void loadOperator())

// Saat terputus semua aksi dinonaktifkan: data di layar mungkin sudah tidak terbaru.
const ready = computed(() => online.value && !busy.value && !needLogin.value)
const canNext = computed(() => ready.value && (service.value?.waiting ?? 0) > 0)
const canRecall = computed(() => ready.value && !!active.value)
const canServe = computed(() => ready.value && active.value?.status === 'called')
const canFinish = computed(() => ready.value && !!active.value)

const callNext = (): Promise<void> =>
  run(window.api.queue.callNext, (e) =>
    e ? { tone: 'ok', text: `${e.ticket.code} dipanggil` } : { tone: 'info', text: 'Tidak ada antrean menunggu' }
  )
const recall = (): Promise<void> =>
  run(window.api.queue.recall, (e) => ({ tone: 'ok', text: `${e!.ticket.code} dipanggil ulang` }))
const serve = (): Promise<void> =>
  run(window.api.queue.startServing, (e) => ({ tone: 'ok', text: `${e!.ticket.code} mulai dilayani` }))
const finish = (): Promise<void> =>
  run(window.api.queue.finish, (e) => ({ tone: 'ok', text: `${e!.ticket.code} selesai` }))
const skip = (): Promise<void> =>
  run(window.api.queue.skip, (e) => ({ tone: 'info', text: `${e!.ticket.code} dilewati — bisa dipanggil lagi dari daftar` }))
const callTicket = (t: Ticket): Promise<void> =>
  run(() => window.api.queue.callTicket(t.id), (e) => ({ tone: 'ok', text: `${e!.ticket.code} dipanggil` }))

// --- Keyboard: F1 panggil, F2 ulang, F3 layani, F4 selesai, F8 lewati -------
function onKey(e: KeyboardEvent): void {
  const map: Record<string, () => void> = {
    F1: () => canNext.value && callNext(),
    F2: () => canRecall.value && recall(),
    F3: () => canServe.value && serve(),
    F4: () => canFinish.value && finish(),
    F8: () => canFinish.value && (confirmSkip.value = true)
  }
  if (confirmSkip.value && e.key === 'Enter') return void (e.preventDefault(), skip())
  if (e.key === 'Escape') return void (confirmSkip.value = false)
  if (map[e.key]) {
    e.preventDefault()
    map[e.key]()
  }
}

let stop: (() => void) | null = null
let offSettings: (() => void) | null = null
onMounted(() => {
  stop = queue.start()
  // Akun ditambah / dinonaktifkan dari PC Admin → status login diperiksa ulang.
  offSettings = window.api.branding.onChanged(() => void loadOperator())
  void loadOperator()
  loadSkipped()
  window.addEventListener('keydown', onKey)
})
onBeforeUnmount(() => {
  stop?.()
  offSettings?.()
  window.removeEventListener('keydown', onKey)
})
</script>

<template>
  <div class="relative flex h-full flex-col" :class="tone">
    <OperatorLogin v-if="needLogin" :counter-name="counter?.name ?? null" @logged-in="operator = $event" />
    <AppTopBar>
      <div v-if="counter" class="flex items-center gap-3 rounded-btn border border-line bg-canvas py-1.5 pr-4 pl-1.5">
        <span class="rounded-badge bg-(--tone) px-3 py-1 text-[13px] font-bold uppercase tracking-wider text-white">
          {{ counter.name }}
        </span>
        <span class="text-[14px] font-semibold text-ink-soft">{{ counter.serviceName }}</span>
      </div>
      <div v-if="operator" class="flex items-center gap-2 rounded-btn border border-line bg-canvas py-1.5 pr-1.5 pl-4">
        <span class="text-[14px] font-semibold">{{ operator.fullName }}</span>
        <button type="button" class="btn btn-ghost px-3 py-1 text-[13px]" @click="logout"><LogOut :size="16" /> Keluar</button>
      </div>
    </AppTopBar>

    <div v-if="!online" class="flex items-center justify-center gap-3 bg-offline-tint px-6 py-2.5 text-[14px] font-semibold text-offline">
      <WifiOff :size="18" />
      {{ dbStatus.reconnecting ? 'Terputus dari server — menyambung ulang otomatis. Tombol aktif kembali setelah tersambung.' : 'Menghubungkan ke server…' }}
      <span class="font-normal opacity-80">{{ dbStatus.message }}</span>
    </div>

    <main class="grid min-h-0 flex-1 grid-cols-12 gap-6 overflow-auto p-6">
      <!-- Panel aksi (8 kolom) -->
      <section class="col-span-8 flex min-h-0 flex-col gap-5">
        <div class="rounded-card border-2 bg-card p-7 shadow-tier2" :class="active ? 'border-(--tone)' : 'border-line'">
          <div class="flex items-center justify-between">
            <span class="text-[13px] font-bold uppercase tracking-[0.2em] text-muted">Nomor saat ini</span>
            <StatusBadge :status="active?.status ?? null" />
          </div>
          <template v-if="active">
            <div class="num mt-1 text-[120px] leading-none tracking-[-0.04em] text-(--tone)">{{ active.code }}</div>
            <div class="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-[15px] text-ink-soft">
              <span>Dipanggil <strong class="num text-ink">{{ formatTime(active.calledAt!) }}</strong></span>
              <span>
                {{ active.status === 'serving' ? 'Lama layanan' : 'Menunggu datang' }}
                <strong class="num text-ink">{{ elapsed }}</strong>
              </span>
              <span v-if="callCount > 1" class="rounded-badge bg-called-tint px-2.5 py-0.5 text-[12px] font-bold uppercase text-called">
                Panggilan ke-{{ callCount }}
              </span>
            </div>
          </template>
          <div v-else class="py-8">
            <div class="num text-[72px] leading-none text-line">—</div>
            <div class="mt-3 text-[17px] text-muted">Belum ada nomor dipanggil. Tekan <strong>Panggil berikutnya</strong>.</div>
          </div>
        </div>

        <button
          type="button"
          class="btn btn-primary h-24 w-full justify-between px-8 text-left shadow-tier2"
          :disabled="!canNext"
          @click="callNext"
        >
          <span class="flex items-center gap-4">
            <Megaphone :size="34" />
            <span>
              <span class="block text-[26px] font-bold leading-tight">Panggil berikutnya</span>
              <span class="block text-[15px] font-semibold text-white/85">
                <template v-if="service?.nextWaitingCode">
                  Berikutnya <span class="num">{{ service.nextWaitingCode }}</span> · {{ service.waiting }} menunggu
                </template>
                <template v-else>Tidak ada antrean menunggu</template>
              </span>
            </span>
          </span>
          <span class="kbd text-white">F1</span>
        </button>

        <!-- Shortcut di pojok tombol agar label tetap satu baris di layar 1280 px -->
        <div class="grid grid-cols-4 gap-4">
          <button type="button" class="btn btn-outline relative h-16 whitespace-nowrap px-3 text-brand" :disabled="!canRecall" @click="recall">
            <Repeat :size="22" /> Panggil ulang <span class="kbd absolute top-1 right-1.5 scale-90">F2</span>
          </button>
          <button type="button" class="btn btn-outline relative h-16 whitespace-nowrap px-3 text-serving" :disabled="!canServe" @click="serve">
            <UserCheck :size="22" /> Mulai layani <span class="kbd absolute top-1 right-1.5 scale-90">F3</span>
          </button>
          <div class="relative">
            <button
              type="button"
              class="btn btn-outline relative h-16 w-full whitespace-nowrap px-3 text-skipped"
              :disabled="!canFinish"
              @click="confirmSkip = !confirmSkip"
            >
              <SkipForward :size="22" /> Lewati <span class="kbd absolute top-1 right-1.5 scale-90">F8</span>
            </button>
            <div
              v-if="confirmSkip"
              class="absolute bottom-full left-1/2 z-20 mb-3 w-72 -translate-x-1/2 rounded-card border border-line bg-card p-4 shadow-tier2"
            >
              <div class="text-[15px] font-bold text-ink">Lewati {{ active?.code }}?</div>
              <div class="mt-1 text-[13px] text-ink-soft">Anggota tidak datang. Nomor bisa dipanggil lagi dari daftar Dilewati.</div>
              <div class="mt-3 flex justify-end gap-2">
                <button type="button" class="btn btn-ghost px-3 py-1.5 text-[14px]" @click="confirmSkip = false">Batal</button>
                <button type="button" class="btn bg-skipped px-3 py-1.5 text-[14px] text-white" @click="skip">Ya, lewati ↵</button>
              </div>
            </div>
          </div>
          <button type="button" class="btn relative h-16 whitespace-nowrap bg-serving px-3 text-white hover:brightness-95" :disabled="!canFinish" @click="finish">
            <CircleCheck :size="22" /> Selesai <span class="kbd absolute top-1 right-1.5 scale-90 text-white">F4</span>
          </button>
        </div>

        <div
          v-if="feedback"
          class="flex items-center gap-3 rounded-btn px-4 py-3 text-[15px] font-semibold"
          :class="{
            'bg-serving-tint text-serving': feedback.tone === 'ok',
            'bg-waiting-tint text-ink-soft': feedback.tone === 'info',
            'bg-skipped-tint text-skipped': feedback.tone === 'error'
          }"
        >
          <CircleAlert v-if="feedback.tone === 'error'" :size="20" />
          <CircleCheck v-else :size="20" />
          {{ feedback.text }}
        </div>
      </section>

      <!-- Panel info (4 kolom) -->
      <aside class="col-span-4 flex min-h-0 flex-col gap-5">
        <div class="card p-5">
          <div class="flex items-center gap-2 text-[13px] font-bold uppercase tracking-wider text-muted">
            <Users :size="16" /> Antrean {{ service?.name }}
          </div>
          <div class="mt-3 grid grid-cols-2 gap-3">
            <div class="rounded-btn bg-(--tone-tint) p-4">
              <div class="num text-[44px] leading-none text-(--tone)">{{ service?.waiting ?? 0 }}</div>
              <div class="mt-1 text-[13px] font-semibold text-ink-soft">Menunggu</div>
            </div>
            <div class="rounded-btn bg-canvas p-4">
              <div class="num text-[44px] leading-none text-ink">{{ service?.doneToday ?? 0 }}</div>
              <div class="mt-1 text-[13px] font-semibold text-ink-soft">Selesai hari ini</div>
            </div>
          </div>
        </div>

        <div class="card p-5">
          <div class="flex items-center justify-between">
            <span class="flex items-center gap-2 text-[13px] font-bold uppercase tracking-wider text-muted">
              <SkipForward :size="16" /> Dilewati
            </span>
            <span class="text-[13px] font-bold text-skipped">{{ skipped.length }}</span>
          </div>
          <p v-if="skipped.length === 0" class="mt-3 text-[14px] text-muted">Tidak ada nomor yang dilewati.</p>
          <ul v-else class="mt-3 flex max-h-56 flex-col gap-2 overflow-auto">
            <li v-for="t in skipped" :key="t.id" class="flex items-center justify-between rounded-btn bg-skipped-tint/60 px-3 py-2">
              <span>
                <span class="num text-[22px] text-ink">{{ t.code }}</span>
                <span class="ml-2 text-[13px] text-ink-soft">dilewati {{ t.finishedAt ? formatShortTime(t.finishedAt) : '' }}</span>
              </span>
              <button type="button" class="btn btn-outline px-3 py-1 text-[13px] text-brand" :disabled="busy" @click="callTicket(t)">
                Panggil
              </button>
            </li>
          </ul>
        </div>

        <div class="card min-h-0 flex-1 p-5">
          <div class="flex items-center gap-2 text-[13px] font-bold uppercase tracking-wider text-muted">
            <History :size="16" /> Riwayat panggilan loket ini
          </div>
          <p v-if="myCalls.length === 0" class="mt-3 text-[14px] text-muted">Belum ada panggilan hari ini.</p>
          <ul v-else class="mt-3 flex flex-col divide-y divide-line">
            <li v-for="c in myCalls" :key="c.logId" class="flex items-center justify-between py-2">
              <span class="num text-[20px] text-ink">{{ c.code }}</span>
              <span class="flex items-center gap-3">
                <StatusBadge :status="c.status" />
                <span class="num w-14 text-right text-[14px] text-muted">{{ formatShortTime(c.calledAt) }}</span>
              </span>
            </li>
          </ul>
        </div>
      </aside>
    </main>
  </div>
</template>
