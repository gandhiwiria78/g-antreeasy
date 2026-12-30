<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { Pencil, Plus, UserRound } from 'lucide-vue-next'
import { USER_RULES, validateUser, type UserAdmin, type UserInput } from '@shared/users'
import AdminDialog from './AdminDialog.vue'

defineProps<{ users: UserAdmin[] }>()
const emit = defineEmits<{ saved: [users: UserAdmin[]] }>()

const editing = ref<UserAdmin | 'new' | null>(null)
const form = reactive<UserInput>({ username: '', fullName: '', password: '', active: true })
const saving = ref(false)
const serverError = ref<string | null>(null)

const current = computed(() => (editing.value && editing.value !== 'new' ? editing.value : null))
const formError = computed(() => validateUser(form))
watch(form, () => (serverError.value = null))

function openNew(): void {
  Object.assign(form, { id: undefined, username: '', fullName: '', password: '', active: true })
  serverError.value = null
  editing.value = 'new'
}

function openEdit(u: UserAdmin): void {
  Object.assign(form, { id: u.id, username: u.username, fullName: u.fullName, password: '', active: u.active })
  serverError.value = null
  editing.value = u
}

async function save(): Promise<void> {
  if (formError.value) return
  saving.value = true
  serverError.value = null
  try {
    emit('saved', await window.api.admin.saveUser({ ...form }))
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
        <div class="text-[13px] font-bold uppercase tracking-wider text-muted">Petugas</div>
        <p class="text-[14px] text-ink-soft">
          Akun untuk masuk di PC Kasir / Kredit / CS. Selama belum ada akun aktif, pemanggil bisa dipakai tanpa masuk.
        </p>
      </div>
      <button type="button" class="btn btn-outline shrink-0 text-brand" @click="openNew"><Plus :size="18" /> Tambah petugas</button>
    </div>

    <ul class="divide-y divide-line">
      <li v-for="u in users" :key="u.id" class="flex items-center gap-4 py-3" :class="{ 'opacity-55': !u.active }">
        <span class="flex size-11 shrink-0 items-center justify-center rounded-full bg-brand-tint text-brand"><UserRound :size="22" /></span>
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-2">
            <span class="truncate text-[16px] font-bold">{{ u.fullName }}</span>
            <span v-if="!u.active" class="rounded-badge bg-waiting-tint px-2 py-0.5 text-[11px] font-bold uppercase text-muted">Nonaktif</span>
          </div>
          <div class="truncate text-[13px] text-ink-soft">{{ u.username }} · {{ u.callCount }} panggilan</div>
        </div>
        <button type="button" class="btn btn-ghost shrink-0 text-[15px]" @click="openEdit(u)"><Pencil :size="16" /> Ubah</button>
      </li>
      <li v-if="!users.length" class="py-3 text-[14px] text-muted">Belum ada petugas.</li>
    </ul>

    <AdminDialog
      v-if="editing"
      :title="current ? `Ubah petugas ${current.fullName}` : 'Tambah petugas'"
      :saving="saving"
      :error="serverError ?? formError"
      @close="editing = null"
      @save="save"
    >
      <div class="grid grid-cols-2 gap-4">
        <label class="flex flex-col gap-1.5 text-[13px] font-semibold text-ink-soft">
          Nama pengguna
          <input v-model="form.username" class="field" autocomplete="off" :maxlength="USER_RULES.usernameMax" placeholder="mis. siti.aminah" />
        </label>
        <label class="flex flex-col gap-1.5 text-[13px] font-semibold text-ink-soft">
          Nama petugas
          <input v-model="form.fullName" class="field" :maxlength="USER_RULES.fullNameMax" placeholder="mis. Siti Aminah" />
        </label>
        <label class="col-span-2 flex flex-col gap-1.5 text-[13px] font-semibold text-ink-soft">
          {{ current ? 'Kata sandi baru (kosongkan bila tidak diubah)' : 'Kata sandi' }}
          <input v-model="form.password" type="password" class="field" autocomplete="new-password" :maxlength="USER_RULES.passwordMax" />
        </label>
      </div>
      <label class="mt-4 flex cursor-pointer items-start gap-3 text-[14px]">
        <input v-model="form.active" type="checkbox" class="mt-1 size-4 accent-brand" />
        <span>
          <span class="font-semibold">Aktif</span>
          <span class="block text-ink-soft">
            Akun nonaktif tidak bisa masuk, dan petugas yang sedang masuk langsung keluar. Riwayat panggilannya tetap tersimpan.
          </span>
        </span>
      </label>
    </AdminDialog>
  </section>
</template>
