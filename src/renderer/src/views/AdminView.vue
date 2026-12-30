<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { Settings } from 'lucide-vue-next'
import AppTopBar from '@renderer/components/AppTopBar.vue'
import StatusBadge from '@renderer/components/StatusBadge.vue'
import CounterManager from '@renderer/components/admin/CounterManager.vue'
import BackupPanel from '@renderer/components/admin/BackupPanel.vue'
import ReportPanel from '@renderer/components/admin/ReportPanel.vue'
import ServiceManager from '@renderer/components/admin/ServiceManager.vue'
import { useAppStore } from '@renderer/stores/app'
import { useQueueStore } from '@renderer/stores/queue'
import UserManager from '@renderer/components/admin/UserManager.vue'
import type { UserAdmin } from '@shared/users'
import type { CounterAdmin, ServiceAdmin } from '@shared/admin'
import { serviceTone } from '@shared/queue'

const queue = useQueueStore()
const app = useAppStore()
const { snapshot } = storeToRefs(queue)

// Daftar lengkap (termasuk yang nonaktif) untuk dikelola; dimuat ulang bila diubah dari PC lain.
const services = ref<ServiceAdmin[]>([])
const counters = ref<CounterAdmin[]>([])
const users = ref<UserAdmin[]>([])
const manageError = ref<string | null>(null)

async function loadManaged(): Promise<void> {
  try {
    ;[services.value, counters.value, users.value] = await Promise.all([
      window.api.admin.services(),
      window.api.admin.counters(),
      window.api.admin.users()
    ])
    manageError.value = null
  } catch (err) {
    manageError.value = (err as Error).message
  }
}

function onServicesSaved(list: ServiceAdmin[]): void {
  services.value = list
  // Nama / prefix layanan ikut tampil di daftar loket.
  void loadManaged()
}

let stop: (() => void) | null = null
let offSettings: (() => void) | null = null
onMounted(() => {
  stop = queue.start()
  offSettings = window.api.branding.onChanged(() => void loadManaged())
  void loadManaged()
})
onBeforeUnmount(() => {
  stop?.()
  offSettings?.()
})
watch(
  () => app.dbStatus.connected,
  (connected) => connected && void loadManaged()
)
</script>

<template>
  <div class="flex h-full flex-col">
    <AppTopBar />
    <main class="flex min-h-0 flex-1 flex-col gap-6 overflow-auto p-6">
      <div class="grid grid-cols-[repeat(auto-fit,minmax(280px,1fr))] gap-5">
        <div v-for="s in snapshot?.services ?? []" :key="s.id" class="card p-5" :class="serviceTone(s.prefix)">
          <div class="text-[13px] font-bold uppercase tracking-wider text-(--tone-strong)">{{ s.name }}</div>
          <div class="mt-3 grid grid-cols-3 gap-3">
            <div><div class="num text-[40px] leading-none text-(--tone)">{{ s.waiting }}</div><div class="text-[13px] text-ink-soft">Menunggu</div></div>
            <div><div class="num text-[40px] leading-none">{{ s.doneToday }}</div><div class="text-[13px] text-ink-soft">Selesai</div></div>
            <div><div class="num text-[40px] leading-none">{{ s.lastNumber }}</div><div class="text-[13px] text-ink-soft">Tiket dicetak</div></div>
          </div>
        </div>
      </div>

      <div class="card p-5">
        <div class="text-[13px] font-bold uppercase tracking-wider text-muted">Loket</div>
        <ul class="mt-3 divide-y divide-line">
          <li v-for="c in snapshot?.counters ?? []" :key="c.id" class="flex items-center justify-between py-2.5">
            <span class="font-semibold">{{ c.name }} <span class="font-normal text-muted">· {{ c.serviceName }}</span></span>
            <span class="flex items-center gap-3">
              <span class="num text-[20px]">{{ c.active?.code ?? '—' }}</span>
              <StatusBadge :status="c.active?.status ?? null" />
            </span>
          </li>
        </ul>
      </div>

      <p v-if="manageError" class="card p-5 text-[14px] font-semibold text-skipped">{{ manageError }}</p>
      <div v-else class="grid grid-cols-2 items-start gap-5">
        <ServiceManager :services="services" @saved="onServicesSaved" />
        <CounterManager :services="services" :counters="counters" @saved="counters = $event" />
      </div>

      <UserManager v-if="!manageError" :users="users" @saved="users = $event" />

      <ReportPanel />

      <BackupPanel />

      <div class="card flex items-center gap-4 border-dashed p-5 text-ink-soft">
        <Settings :size="28" class="text-muted" />
        Nama CU, logo, dan teks berjalan diatur di Setup.
      </div>
    </main>
  </div>
</template>
