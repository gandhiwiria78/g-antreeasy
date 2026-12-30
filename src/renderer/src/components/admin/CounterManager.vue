<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { Pencil, Plus } from 'lucide-vue-next'
import {
  ADMIN_RULES,
  destinationLabel,
  validateCounter,
  type CounterAdmin,
  type CounterInput,
  type ServiceAdmin
} from '@shared/admin'
import { serviceTone } from '@shared/queue'
import AdminDialog from './AdminDialog.vue'

const props = defineProps<{ services: ServiceAdmin[]; counters: CounterAdmin[] }>()
const emit = defineEmits<{ saved: [counters: CounterAdmin[]] }>()

const editing = ref<CounterAdmin | 'new' | null>(null)
const form = reactive<CounterInput>({ serviceId: 0, number: 1, name: '', description: '', active: true })
const saving = ref(false)
const serverError = ref<string | null>(null)
/** Nama loket baru diisi otomatis ("Kasir 2") sampai admin mengetik sendiri. */
const nameTouched = ref(false)

const current = computed(() => (editing.value && editing.value !== 'new' ? editing.value : null))
const formError = computed(() => validateCounter(form))
const service = computed(() => props.services.find((s) => s.id === form.serviceId))
const spoken = computed(() => (service.value ? `${destinationLabel(service.value.audioKey)} ${form.number}` : ''))

function nextNumber(serviceId: number): number {
  const used = new Set(props.counters.filter((c) => c.serviceId === serviceId && c.id !== current.value?.id).map((c) => c.number))
  let n = 1
  while (used.has(n)) n++
  return n
}

function shortName(s: ServiceAdmin): string {
  return s.audioKey === 'cs' ? 'CS' : destinationLabel(s.audioKey)
}

// Pesan penolakan server hilang begitu isian diubah, supaya bisa disimpan lagi.
watch(form, () => (serverError.value = null))

watch(
  () => [form.serviceId, form.number] as const,
  () => {
    if (editing.value === 'new' && !nameTouched.value && service.value) form.name = `${shortName(service.value)} ${form.number}`
  }
)

function openNew(): void {
  const s = props.services.find((x) => x.active) ?? props.services[0]
  nameTouched.value = false
  serverError.value = null
  editing.value = 'new'
  Object.assign(form, { id: undefined, serviceId: s?.id ?? 0, number: s ? nextNumber(s.id) : 1, name: '', description: '', active: true })
  if (s) form.name = `${shortName(s)} ${form.number}`
}

function onServiceChange(): void {
  if (editing.value === 'new') form.number = nextNumber(form.serviceId)
}

function openEdit(c: CounterAdmin): void {
  nameTouched.value = true
  serverError.value = null
  editing.value = c
  Object.assign(form, {
    id: c.id,
    serviceId: c.serviceId,
    number: c.number,
    name: c.name,
    description: c.description ?? '',
    active: c.active
  })
}

async function save(): Promise<void> {
  if (formError.value) return
  saving.value = true
  serverError.value = null
  try {
    emit('saved', await window.api.admin.saveCounter({ ...form, number: Number(form.number) }))
    editing.value = null
  } catch (err) {
    serverError.value = (err as Error).message
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <section class="card p-5">
    <div class="mb-4 flex items-center justify-between gap-4">
      <div>
        <div class="text-[13px] font-bold uppercase tracking-wider text-muted">Loket</div>
        <p class="text-[14px] text-ink-soft">Setiap PC pemanggil memilih salah satu loket ini di Setup.</p>
      </div>
      <button type="button" class="btn btn-outline shrink-0 text-brand" :disabled="!services.length" @click="openNew">
        <Plus :size="18" /> Tambah loket
      </button>
    </div>

    <ul class="divide-y divide-line">
      <li v-for="c in counters" :key="c.id" class="flex items-center gap-4 py-3" :class="{ 'opacity-55': !c.active }">
        <span class="num w-11 shrink-0 text-center text-[24px] text-(--tone)" :class="serviceTone(c.prefix)">{{ c.number }}</span>
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-2">
            <span class="truncate text-[16px] font-bold">{{ c.name }}</span>
            <span v-if="!c.active" class="rounded-badge bg-waiting-tint px-2 py-0.5 text-[11px] font-bold uppercase text-muted">Nonaktif</span>
            <span v-else-if="c.busy" class="rounded-badge bg-serving-tint px-2 py-0.5 text-[11px] font-bold uppercase text-serving">Sedang melayani</span>
          </div>
          <div class="truncate text-[13px] text-ink-soft">
            {{ c.serviceName }} ({{ c.prefix }})<template v-if="c.description"> · {{ c.description }}</template>
          </div>
        </div>
        <button type="button" class="btn btn-ghost shrink-0 text-[15px]" @click="openEdit(c)"><Pencil :size="16" /> Ubah</button>
      </li>
      <li v-if="!counters.length" class="py-3 text-[14px] text-muted">Belum ada loket.</li>
    </ul>

    <AdminDialog
      v-if="editing"
      :title="current ? `Ubah loket ${current.name}` : 'Tambah loket'"
      :saving="saving"
      :error="serverError ?? formError"
      @close="editing = null"
      @save="save"
    >
      <div class="grid grid-cols-[1fr_120px] gap-4">
        <label class="flex flex-col gap-1.5 text-[13px] font-semibold text-ink-soft">
          Layanan
          <select v-model="form.serviceId" class="field" @change="onServiceChange">
            <option v-for="s in services" :key="s.id" :value="s.id">
              {{ s.prefix }} — {{ s.name }}{{ s.active ? '' : ' (nonaktif)' }}
            </option>
          </select>
        </label>
        <label class="flex flex-col gap-1.5 text-[13px] font-semibold text-ink-soft">
          Nomor
          <input v-model.number="form.number" type="number" min="1" :max="ADMIN_RULES.counterNumberMax" class="field num text-[18px]" />
        </label>
        <label class="col-span-2 flex flex-col gap-1.5 text-[13px] font-semibold text-ink-soft">
          <span class="flex justify-between">Nama loket (tampil di layar) <span class="font-normal text-muted">{{ form.name.length }}/{{ ADMIN_RULES.counterNameMax }}</span></span>
          <input v-model="form.name" class="field" :maxlength="ADMIN_RULES.counterNameMax" placeholder="mis. Kasir 2" @input="nameTouched = true" />
        </label>
        <label class="col-span-2 flex flex-col gap-1.5 text-[13px] font-semibold text-ink-soft">
          <span class="flex justify-between">Keterangan lokasi <span class="font-normal text-muted">{{ form.description.length }}/{{ ADMIN_RULES.descriptionMax }}</span></span>
          <input v-model="form.description" class="field" :maxlength="ADMIN_RULES.descriptionMax" placeholder="mis. Meja paling kiri" />
        </label>
      </div>

      <p v-if="spoken" class="mt-4 rounded-btn bg-canvas p-3 text-[14px] text-ink-soft">
        Diucapkan: <strong class="text-ink">“silakan menuju {{ spoken }}”</strong>
      </p>
      <p v-if="current?.busy" class="mt-2 text-[13px] text-ink-soft">
        Loket ini sedang memanggil / melayani tiket — belum bisa dinonaktifkan atau dipindah layanan.
      </p>

      <label class="mt-4 flex cursor-pointer items-start gap-3 text-[14px]">
        <input v-model="form.active" type="checkbox" class="mt-1 size-4 accent-brand" />
        <span>
          <span class="font-semibold">Aktif</span>
          <span class="block text-ink-soft">Loket nonaktif tidak tampil di layar dan tidak bisa memanggil.</span>
        </span>
      </label>
    </AdminDialog>
  </section>
</template>
