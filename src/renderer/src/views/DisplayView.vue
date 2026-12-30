<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { storeToRefs } from 'pinia'
import { WifiOff } from 'lucide-vue-next'
import AppTopBar from '@renderer/components/AppTopBar.vue'
import CounterCard from '@renderer/components/display/CounterCard.vue'
import KioskStage from '@renderer/components/display/KioskStage.vue'
import NowCalling from '@renderer/components/display/NowCalling.vue'
import PromoPanel from '@renderer/components/display/PromoPanel.vue'
import RunningText from '@renderer/components/display/RunningText.vue'
import TakeTicketButton from '@renderer/components/display/TakeTicketButton.vue'
import TicketModal, { type PrintState, type TicketModalState } from '@renderer/components/display/TicketModal.vue'
import { useAppStore } from '@renderer/stores/app'
import { useQueueStore } from '@renderer/stores/queue'
import { announcer } from '@renderer/lib/announcer'
import type { QueueEvent, ServiceQueueState } from '@shared/queue'
import { callPlaylist, SPEECH_WORDS } from '@shared/speech'

const queue = useQueueStore()
const { snapshot, branding, logo, online } = storeToRefs(queue)
const { dbStatus } = storeToRefs(useAppStore())

// Suara panggilan: setiap panggil / panggil ulang dari loket mana pun diumumkan berurutan.
const speaking = announcer.speaking
function announce(event: QueueEvent): void {
  if (event.type === 'ticket.called' || event.type === 'ticket.recalled') {
    announcer.enqueue(String(event.ticket.id), callPlaylist(event))
  }
}

// Gambar latar opsional (diatur di Setup).
const background = ref<string | null>(null)

let stop: (() => void) | null = null
let offAnnounce: (() => void) | null = null
onMounted(() => {
  stop = queue.start()
  void window.api.background.get().then((url) => (background.value = url))
  announcer.preload(SPEECH_WORDS.map((w) => w.key))
  offAnnounce = window.api.queue.onEvent(announce)
})
onBeforeUnmount(() => {
  stop?.()
  offAnnounce?.()
})

const services = computed(() => snapshot.value?.services ?? [])
const counters = computed(() => snapshot.value?.counters ?? [])
const nowCalling = computed(() => snapshot.value?.recentCalls[0] ?? null)
const prefixOf = (serviceId: number): string => services.value.find((s) => s.id === serviceId)?.prefix ?? 'A'

const offline = computed(() => !online.value)

// Satu sentuhan = satu tiket: tombol dikunci selama proses + jeda singkat setelahnya.
const COOLDOWN_MS = 1500
const busy = ref(false)
const modal = ref<TicketModalState>(null)

async function take(service: ServiceQueueState): Promise<void> {
  if (busy.value || offline.value) return
  busy.value = true
  const ahead = service.waiting
  try {
    const event = await window.api.queue.take(service.id)
    modal.value = { kind: 'ok', event, ahead, print: 'printing' }
    void queue.refresh()
    // Nomor sudah sah di database; kegagalan cetak tidak membatalkannya.
    try {
      const outcome = await window.api.print.ticket({
        orgName: branding.value.orgName,
        orgSubtitle: branding.value.orgSubtitle,
        logo: logo.value,
        code: event.ticket.code,
        serviceName: event.service.name,
        createdAt: event.ticket.createdAt,
        ahead
      })
      setPrint(event.ticket.id, outcome === 'disabled' ? 'none' : 'printed')
    } catch (err) {
      setPrint(event.ticket.id, 'failed', (err as Error).message)
    }
  } catch (err) {
    modal.value = { kind: 'error', message: (err as Error).message }
  } finally {
    setTimeout(() => (busy.value = false), COOLDOWN_MS)
  }
}

function setPrint(ticketId: number, print: PrintState, printError?: string): void {
  const m = modal.value
  // Modal bisa sudah ditutup / diganti tiket lain saat pencetakan selesai.
  if (m?.kind === 'ok' && m.event.ticket.id === ticketId) modal.value = { ...m, print, printError }
}
</script>

<template>
  <KioskStage :background="background">
    <div class="flex h-full flex-col">
      <!-- Teks berjalan di top bar agar tidak menutupi video promo -->
      <AppTopBar size="lg" :translucent="!!background">
        <template #center><RunningText :text="branding.runningText" /></template>
      </AppTopBar>

      <!--
        Panggung 1920×1080: top bar 96 + padding 2×24 → tinggi konten 936.
        Promo 1360×765 (tepat 16:9) + jarak 20 + kartu loket ±150. Kolom kanan = sisa 488 px.
      -->
      <main class="flex min-h-0 flex-1 gap-6 p-6">
        <div class="flex w-[1360px] shrink-0 flex-col gap-5">
          <PromoPanel :org-name="branding.orgName" :org-subtitle="branding.orgSubtitle" :logo="logo" />
          <div
            class="grid min-h-0 flex-1 gap-4"
            :style="{ gridTemplateColumns: `repeat(${Math.min(Math.max(counters.length, 1), 4)}, minmax(0, 1fr))` }"
          >
            <CounterCard
              v-for="c in counters.slice(0, 4)"
              :key="c.id"
              :counter="c"
              :prefix="prefixOf(c.serviceId)"
              :translucent="!!background"
            />
          </div>
        </div>

        <div class="flex min-h-0 min-w-0 flex-1 flex-col gap-5">
          <NowCalling :call="nowCalling" :speaking="speaking" />
          <TakeTicketButton
            v-for="s in services"
            :key="s.id"
            :service="s"
            :disabled="busy || offline"
            @take="take(s)"
          />
        </div>
      </main>
    </div>

    <TicketModal :state="modal" :org-name="branding.orgName" @close="modal = null" />

    <div v-if="offline" class="absolute inset-x-0 bottom-0 z-40 flex items-center justify-center gap-3 bg-offline py-4 text-[22px] font-bold text-white">
      <WifiOff :size="28" />
      {{ dbStatus.reconnecting ? 'Sistem antrean terputus dari server — menyambung ulang, mohon tunggu sebentar' : 'Menghubungkan ke server antrean…' }}
    </div>
  </KioskStage>
</template>
