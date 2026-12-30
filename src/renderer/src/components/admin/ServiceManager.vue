<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { ArrowDown, ArrowUp, Pencil, Plus } from 'lucide-vue-next'
import {
  ADMIN_RULES,
  DESTINATION_WORDS,
  RECORDED_PREFIXES,
  destinationLabel,
  validateService,
  type ServiceAdmin,
  type ServiceInput
} from '@shared/admin'
import { serviceTone } from '@shared/queue'
import AdminDialog from './AdminDialog.vue'

const props = defineProps<{ services: ServiceAdmin[] }>()
const emit = defineEmits<{ saved: [services: ServiceAdmin[]] }>()

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')

const editing = ref<ServiceAdmin | 'new' | null>(null)
const form = reactive<ServiceInput>({ prefix: 'A', name: '', description: '', audioKey: 'kasir', active: true })
const saving = ref(false)
const serverError = ref<string | null>(null)
const listError = ref<string | null>(null)

const current = computed(() => (editing.value && editing.value !== 'new' ? editing.value : null))
const takenPrefixes = computed(
  () => new Map(props.services.filter((s) => s.id !== current.value?.id).map((s) => [s.prefix, s.name]))
)
const prefixLocked = computed(() => (current.value?.ticketsToday ?? 0) > 0)
const formError = computed(() => validateService(form))

// Pesan penolakan server hilang begitu isian diubah, supaya bisa disimpan lagi.
watch(form, () => (serverError.value = null))

function openNew(): void {
  const free = LETTERS.find((l) => !props.services.some((s) => s.prefix === l)) ?? 'A'
  Object.assign(form, { id: undefined, prefix: free, name: '', description: '', audioKey: 'loket', active: true })
  serverError.value = null
  editing.value = 'new'
}

function openEdit(s: ServiceAdmin): void {
  Object.assign(form, {
    id: s.id,
    prefix: s.prefix,
    name: s.name,
    description: s.description ?? '',
    audioKey: s.audioKey,
    active: s.active
  })
  serverError.value = null
  editing.value = s
}

async function save(): Promise<void> {
  if (formError.value) return
  saving.value = true
  serverError.value = null
  try {
    emit('saved', await window.api.admin.saveService({ ...form }))
    editing.value = null
  } catch (err) {
    serverError.value = (err as Error).message
  } finally {
    saving.value = false
  }
}

async function move(s: ServiceAdmin, direction: -1 | 1): Promise<void> {
  listError.value = null
  try {
    emit('saved', await window.api.admin.moveService(s.id, direction))
  } catch (err) {
    listError.value = (err as Error).message
  }
}
</script>

<template>
  <section class="card p-5">
    <div class="mb-4 flex items-center justify-between gap-4">
      <div>
        <div class="text-[13px] font-bold uppercase tracking-wider text-muted">Layanan</div>
        <p class="text-[14px] text-ink-soft">Tombol ambil tiket di layar depan, urut dari atas. Berlaku untuk semua PC.</p>
      </div>
      <button type="button" class="btn btn-outline shrink-0 text-brand" @click="openNew"><Plus :size="18" /> Tambah layanan</button>
    </div>

    <p v-if="listError" class="mb-3 text-[14px] font-semibold text-skipped">{{ listError }}</p>

    <ul class="divide-y divide-line">
      <li v-for="(s, i) in services" :key="s.id" class="flex items-center gap-4 py-3" :class="{ 'opacity-55': !s.active }">
        <span
          class="num flex size-11 shrink-0 items-center justify-center rounded-btn bg-(--tone) text-[22px] text-white"
          :class="serviceTone(s.prefix)"
        >
          {{ s.prefix }}
        </span>
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-2">
            <span class="truncate text-[16px] font-bold">{{ s.name }}</span>
            <span v-if="!s.active" class="rounded-badge bg-waiting-tint px-2 py-0.5 text-[11px] font-bold uppercase text-muted">Nonaktif</span>
          </div>
          <div class="truncate text-[13px] text-ink-soft">
            Suara: “silakan menuju {{ destinationLabel(s.audioKey) }} …” · {{ s.counterCount }} loket
            <template v-if="s.description"> · {{ s.description }}</template>
          </div>
        </div>
        <div class="flex shrink-0 items-center gap-1">
          <button type="button" class="btn btn-ghost px-2.5" :disabled="i === 0" aria-label="Naikkan" @click="move(s, -1)">
            <ArrowUp :size="18" />
          </button>
          <button
            type="button"
            class="btn btn-ghost px-2.5"
            :disabled="i === services.length - 1"
            aria-label="Turunkan"
            @click="move(s, 1)"
          >
            <ArrowDown :size="18" />
          </button>
          <button type="button" class="btn btn-ghost text-[15px]" @click="openEdit(s)"><Pencil :size="16" /> Ubah</button>
        </div>
      </li>
    </ul>

    <AdminDialog
      v-if="editing"
      :title="current ? `Ubah layanan ${current.name}` : 'Tambah layanan'"
      :saving="saving"
      :error="serverError ?? formError"
      @close="editing = null"
      @save="save"
    >
      <div class="grid grid-cols-[120px_1fr] gap-4">
        <label class="flex flex-col gap-1.5 text-[13px] font-semibold text-ink-soft">
          Prefix tiket
          <select v-model="form.prefix" class="field num text-[18px]" :disabled="prefixLocked">
            <option v-for="l in LETTERS" :key="l" :value="l" :disabled="takenPrefixes.has(l)">
              {{ l }}{{ takenPrefixes.has(l) ? ` — ${takenPrefixes.get(l)}` : RECORDED_PREFIXES.includes(l) ? '' : ' (perlu rekaman)' }}
            </option>
          </select>
        </label>
        <label class="flex flex-col gap-1.5 text-[13px] font-semibold text-ink-soft">
          <span class="flex justify-between">Nama layanan <span class="font-normal text-muted">{{ form.name.length }}/{{ ADMIN_RULES.serviceNameMax }}</span></span>
          <input v-model="form.name" class="field" :maxlength="ADMIN_RULES.serviceNameMax" placeholder="mis. Customer Service" />
        </label>
        <label class="col-span-2 flex flex-col gap-1.5 text-[13px] font-semibold text-ink-soft">
          <span class="flex justify-between">Keterangan di tombol ambil tiket <span class="font-normal text-muted">{{ form.description.length }}/{{ ADMIN_RULES.descriptionMax }}</span></span>
          <input v-model="form.description" class="field" :maxlength="ADMIN_RULES.descriptionMax" placeholder="mis. Pengaduan & permintaan rekening koran" />
        </label>
        <label class="col-span-2 flex flex-col gap-1.5 text-[13px] font-semibold text-ink-soft">
          Suara tujuan panggilan
          <select v-model="form.audioKey" class="field">
            <option v-for="w in DESTINATION_WORDS" :key="w.key" :value="w.key">{{ w.label }}</option>
          </select>
        </label>
      </div>

      <p class="mt-4 rounded-btn bg-canvas p-3 text-[14px] text-ink-soft">
        Contoh panggilan: <strong class="text-ink">“Nomor antrean {{ form.prefix }}001, silakan menuju {{ destinationLabel(form.audioKey) }} 1”</strong>
      </p>
      <p v-if="prefixLocked" class="mt-2 text-[13px] text-ink-soft">
        Prefix terkunci karena hari ini sudah ada {{ current?.ticketsToday }} tiket layanan ini. Bisa diubah besok sebelum tiket pertama.
      </p>

      <label class="mt-4 flex cursor-pointer items-start gap-3 text-[14px]">
        <input v-model="form.active" type="checkbox" class="mt-1 size-4 accent-brand" />
        <span>
          <span class="font-semibold">Aktif</span>
          <span class="block text-ink-soft">Layanan nonaktif tidak tampil di layar depan; loketnya tidak bisa memanggil.</span>
        </span>
      </label>
    </AdminDialog>
  </section>
</template>
