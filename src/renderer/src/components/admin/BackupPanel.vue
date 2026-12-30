<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { CircleAlert, CircleCheck, DatabaseBackup, History } from 'lucide-vue-next'
import { RESTORE_CONFIRM_WORD, type BackupSummary } from '@shared/backup'

const summary = ref<BackupSummary | null>(null)
const busy = ref(false)
const notice = ref<{ ok: boolean; text: string } | null>(null)
/** Backup yang sedang akan dipulihkan (menunggu konfirmasi ketik). */
const restoring = ref<string | null>(null)
const typed = ref('')

const dateText = (iso: string): string =>
  new Date(iso).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })
const sizeText = (b: number): string => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`)

async function load(): Promise<void> {
  try {
    summary.value = await window.api.admin.backups()
  } catch (err) {
    notice.value = { ok: false, text: (err as Error).message }
  }
}

async function run(action: () => Promise<BackupSummary>, done: string): Promise<void> {
  busy.value = true
  notice.value = null
  try {
    summary.value = await action()
    notice.value = { ok: true, text: done }
    restoring.value = null
    typed.value = ''
  } catch (err) {
    notice.value = { ok: false, text: (err as Error).message }
  } finally {
    busy.value = false
  }
}

const backupNow = (): Promise<void> => run(() => window.api.admin.backupNow(), 'Backup dibuat.')
const restore = (): Promise<void> =>
  run(
    () => window.api.admin.restore(restoring.value!, typed.value),
    'Data dipulihkan. Backup pengaman sebelum pemulihan juga tersimpan.'
  )

onMounted(load)
</script>

<template>
  <section class="card p-5">
    <div class="mb-4 flex flex-wrap items-center justify-between gap-4">
      <div>
        <div class="text-[13px] font-bold uppercase tracking-wider text-muted">Cadangan data</div>
        <p class="text-[14px] text-ink-soft">
          PC server membuat backup otomatis setiap hari (14 terbaru disimpan). Backup manual di sini tersimpan di
          <strong>PC ini</strong> — jalankan dari PC Admin untuk mendapat salinan di luar server.
        </p>
      </div>
      <button type="button" class="btn btn-outline shrink-0 text-brand" :disabled="busy" @click="backupNow">
        <DatabaseBackup :size="18" /> Cadangkan sekarang
      </button>
    </div>

    <p v-if="summary" class="mb-2 text-[13px] text-muted select-text">Folder: {{ summary.dir }}</p>

    <ul v-if="summary?.list.length" class="divide-y divide-line">
      <li v-for="b in summary.list" :key="b.name" class="flex items-center gap-4 py-2.5">
        <div class="min-w-0 flex-1">
          <span class="text-[15px] font-semibold">{{ dateText(b.createdAt) }}</span>
          <span v-if="b.beforeRestore" class="ml-2 rounded-badge bg-waiting-tint px-2 py-0.5 text-[11px] font-bold uppercase text-muted">Sebelum pemulihan</span>
          <div class="truncate text-[13px] text-ink-soft">{{ b.name }} · {{ sizeText(b.size) }}</div>
        </div>
        <button v-if="restoring !== b.name" type="button" class="btn btn-ghost shrink-0 text-[15px]" :disabled="busy" @click="(restoring = b.name), (typed = '')">
          <History :size="16" /> Pulihkan
        </button>
      </li>
    </ul>
    <p v-else-if="summary" class="text-[14px] text-muted">Belum ada backup di PC ini.</p>

    <div v-if="restoring" class="mt-4 rounded-btn border-2 border-skipped/40 bg-skipped-tint p-4">
      <p class="text-[14px] font-semibold text-skipped">
        Semua data sekarang (tiket, layanan, loket, petugas, pengaturan) akan DIGANTI dengan isi {{ restoring }}.
        Backup pengaman dibuat otomatis lebih dulu.
      </p>
      <div class="mt-3 flex flex-wrap items-center gap-3">
        <input v-model="typed" class="field w-[220px]" :placeholder="`Ketik ${RESTORE_CONFIRM_WORD}`" autocomplete="off" />
        <button type="button" class="btn btn-primary bg-skipped" :disabled="busy || typed !== RESTORE_CONFIRM_WORD" @click="restore">
          {{ busy ? 'Memulihkan…' : 'Pulihkan sekarang' }}
        </button>
        <button type="button" class="btn btn-ghost" :disabled="busy" @click="restoring = null">Batal</button>
      </div>
    </div>

    <p v-if="notice" class="mt-3 flex items-center gap-1.5 text-[14px] font-semibold" :class="notice.ok ? 'text-serving' : 'text-skipped'">
      <CircleCheck v-if="notice.ok" :size="18" /><CircleAlert v-else :size="18" />{{ notice.text }}
    </p>
  </section>
</template>
