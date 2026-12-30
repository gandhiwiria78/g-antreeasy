<script setup lang="ts">
import { computed, reactive, ref, watch, type Component } from 'vue'
import { storeToRefs } from 'pinia'
import {
  CircleAlert,
  CircleCheck,
  FolderOpen,
  Headset,
  Image as ImageIcon,
  KeyRound,
  Landmark,
  Monitor,
  Play,
  Power,
  Printer,
  Server,
  Settings,
  Volume2
} from 'lucide-vue-next'
import OrgLogo from '@renderer/components/OrgLogo.vue'
import UpdatePanel from '@renderer/components/UpdatePanel.vue'
import { announcer } from '@renderer/lib/announcer'
import { prepareLogo } from '@renderer/lib/logo'
import { BRANDING_RULES, validateBranding } from '@shared/branding'
import { useAppStore } from '@renderer/stores/app'
import type { AudioFileStatus } from '@shared/api'
import { callPlaylist } from '@shared/speech'
import {
  ROLE_LABELS,
  type CounterOption,
  type PrinterConfig,
  type PrinterInfo,
  type ProbeResult,
  type Role
} from '@shared/types'

const { config, info } = storeToRefs(useAppStore())

const roles = Object.keys(ROLE_LABELS) as Role[]
const ROLE_ICONS: Record<Role, Component> = { DISPLAY: Monitor, CALLER: Headset, ADMIN: Settings }

const mediaPath = ref('')
async function openMedia(): Promise<void> {
  mediaPath.value = await window.api.media.openFolder()
}

// --- Identitas CU (database, berlaku untuk semua PC) ---------------------------
const { dbStatus } = storeToRefs(useAppStore())
const identity = reactive({ orgName: '', orgSubtitle: '', runningText: '' })
const identityLogo = ref<string | null>(null)
/** undefined = logo tidak diubah sejak dimuat. */
const logoChange = ref<string | null | undefined>(undefined)
const identityLoaded = ref(false)
const identityMsg = ref<{ ok: boolean; text: string } | null>(null)
const savingIdentity = ref(false)
const logoInput = ref<HTMLInputElement | null>(null)

async function loadIdentity(): Promise<void> {
  try {
    const [b, logo] = await Promise.all([window.api.branding.get(), window.api.branding.logo()])
    Object.assign(identity, { orgName: b.orgName, orgSubtitle: b.orgSubtitle, runningText: b.runningText })
    identityLogo.value = logo
    logoChange.value = undefined
    identityLoaded.value = true
  } catch {
    identityLoaded.value = false
  }
}
watch(
  () => dbStatus.value.connected,
  (connected) => connected && !identityLoaded.value && loadIdentity(),
  { immediate: true }
)

async function onLogoPicked(e: Event): Promise<void> {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  identityMsg.value = null
  try {
    identityLogo.value = await prepareLogo(file)
    logoChange.value = identityLogo.value
  } catch (err) {
    identityMsg.value = { ok: false, text: (err as Error).message }
  }
}

function removeLogo(): void {
  identityLogo.value = null
  logoChange.value = null
}

const identityError = computed(() =>
  validateBranding({ ...identity, logo: undefined })
)

async function saveIdentity(): Promise<void> {
  savingIdentity.value = true
  identityMsg.value = null
  try {
    await window.api.branding.save({
      orgName: identity.orgName,
      orgSubtitle: identity.orgSubtitle,
      runningText: identity.runningText,
      logo: logoChange.value
    })
    logoChange.value = undefined
    identityMsg.value = { ok: true, text: 'Tersimpan — semua PC langsung memakai identitas baru.' }
  } catch (err) {
    identityMsg.value = { ok: false, text: (err as Error).message }
  } finally {
    savingIdentity.value = false
  }
}

// --- Gambar latar layar depan -------------------------------------------------
const background = ref<string | null>(null)
const backgroundError = ref('')
void window.api.background.get().then((url) => (background.value = url))

async function chooseBackground(): Promise<void> {
  backgroundError.value = ''
  try {
    const url = await window.api.background.choose()
    if (url) background.value = url
  } catch (err) {
    backgroundError.value = (err as Error).message
  }
}

async function clearBackground(): Promise<void> {
  await window.api.background.clear()
  background.value = null
}

const form = reactive({
  role: config.value?.role ?? null,
  serverEnabled: config.value?.server.enabled ?? false,
  host: config.value?.db.host ?? '',
  port: config.value?.db.port ?? 5432,
  database: config.value?.db.database ?? '',
  user: config.value?.db.user ?? '',
  password: '',
  counterId: config.value?.counterId ?? null
})
const hasSavedPassword = config.value?.db.hasPassword ?? false

const probing = ref(false)
const saving = ref(false)
const probe = ref<ProbeResult | null>(null)
const counters = ref<CounterOption[]>([])
const saveError = ref('')

// Setiap perubahan alamat DB mewajibkan tes koneksi ulang sebelum simpan.
watch(
  () => [form.serverEnabled, form.host, form.port, form.database, form.user, form.password],
  () => (probe.value = null)
)

// Server baru butuh password untuk user aplikasi; PC lain memakai password yang sama.
const canProbe = computed(
  () => (form.serverEnabled || form.host.trim() !== '') && (form.password !== '' || hasSavedPassword)
)

// IPC hanya menerima objek biasa, bukan proxy reaktif.
function dbInput(): { host: string; port: number; database: string; user: string; password: string } {
  return {
    host: form.serverEnabled ? '127.0.0.1' : form.host.trim(),
    port: Number(form.port),
    database: form.database.trim(),
    user: form.user.trim(),
    password: form.password
  }
}

async function testConnection(): Promise<void> {
  probing.value = true
  try {
    probe.value = await window.api.db.probe(dbInput(), form.serverEnabled)
    counters.value = probe.value.counters
    if (!counters.value.some((c) => c.id === form.counterId)) form.counterId = null
  } finally {
    probing.value = false
  }
}

// --- Printer struk (peran DISPLAY) ------------------------------------------
const printers = ref<PrinterInfo[]>([])
const printer = reactive<PrinterConfig>({
  name: config.value?.printer.name ?? null,
  paperWidth: config.value?.printer.paperWidth ?? 58
})
const testing = ref(false)
const testResult = ref<{ ok: boolean; text: string } | null>(null)

async function loadPrinters(): Promise<void> {
  printers.value = await window.api.print.printers()
}
watch(
  () => form.role,
  (role) => role === 'DISPLAY' && printers.value.length === 0 && loadPrinters(),
  { immediate: true }
)
watch(() => [printer.name, printer.paperWidth], () => (testResult.value = null))

async function testPrint(): Promise<void> {
  testing.value = true
  testResult.value = null
  try {
    const outcome = await window.api.print.test(
      {
        orgName: 'CONTOH STRUK',
        orgSubtitle: 'Cetak tes printer antrean',
        code: 'A001',
        serviceName: 'Setor / Kasir',
        createdAt: new Date().toISOString(),
        ahead: 3
      },
      { name: printer.name, paperWidth: printer.paperWidth }
    )
    testResult.value = { ok: true, text: outcome === 'pdf' ? 'Struk contoh disimpan ke PDF (mode uji).' : 'Struk contoh terkirim ke printer.' }
  } catch (err) {
    testResult.value = { ok: false, text: (err as Error).message }
  } finally {
    testing.value = false
  }
}

const quitApp = (): Promise<void> => window.api.app.quit()

// --- Suara panggilan (peran DISPLAY) ----------------------------------------
const audioFiles = ref<AudioFileStatus[]>([])
const audioPath = ref('')
const showAudioList = ref(false)
const audioCount = computed(() => {
  const required = audioFiles.value.filter((f) => !f.optional)
  return {
    custom: required.filter((f) => f.source === 'custom').length,
    bundled: required.filter((f) => f.source === 'bundled').length,
    missing: required.filter((f) => f.source === 'missing').length,
    wholeNumbers: audioFiles.value.filter((f) => f.optional && f.source !== 'missing').length
  }
})
// Daftar: kata wajib dulu, lalu rekaman bilangan utuh yang tersedia.
const audioList = computed(() => audioFiles.value.filter((f) => !f.optional || f.source !== 'missing'))

async function loadAudioStatus(): Promise<void> {
  audioFiles.value = await window.api.audio.status()
  announcer.reload()
}
watch(
  () => form.role,
  (role) => role === 'DISPLAY' && loadAudioStatus(),
  { immediate: true }
)

async function openAudio(): Promise<void> {
  audioPath.value = await window.api.audio.openFolder()
}

function testVoice(): void {
  announcer.reload()
  const sample = { ticket: { number: 123 }, service: { prefix: 'A', audioKey: 'kasir' }, counter: { number: 1 } }
  announcer.enqueue(`tes-${Date.now()}`, callPlaylist(sample as Parameters<typeof callPlaylist>[0]))
}

function playWord(key: string): void {
  announcer.enqueue(`kata-${key}-${Date.now()}`, [key])
}

// --- Keamanan & start otomatis ----------------------------------------------
const autoStart = ref(config.value?.autoStart ?? true)
const hasPin = config.value?.hasAdminPin ?? false
const pin = ref('')
const clearPin = ref(false)
const pinValid = computed(() => pin.value === '' || /^\d{4,8}$/.test(pin.value))

const canSave = computed(
  () =>
    !!form.role &&
    probe.value?.ok === true &&
    (form.role !== 'CALLER' || form.counterId !== null) &&
    pinValid.value
)

async function save(): Promise<void> {
  if (!canSave.value || !form.role) return
  saving.value = true
  saveError.value = ''
  try {
    await window.api.config.save({
      role: form.role,
      db: dbInput(),
      server: { enabled: form.serverEnabled },
      counterId: form.role === 'CALLER' ? form.counterId : null,
      printer: { name: form.role === 'DISPLAY' ? printer.name : null, paperWidth: printer.paperWidth },
      autoStart: autoStart.value,
      adminPin: clearPin.value ? undefined : pin.value || undefined,
      clearAdminPin: clearPin.value
    })
    // Jendela ini akan diganti main process sesuai peran baru.
  } catch (err) {
    saveError.value = (err as Error).message
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="min-h-full bg-canvas">
    <header class="flex h-18 items-center gap-4 bg-card px-8 shadow-[0_1px_8px_rgb(0_0_0/0.04)]">
      <div class="flex size-11 items-center justify-center rounded-xl bg-brand text-white"><Landmark :size="24" /></div>
      <div>
        <div class="text-[20px] font-bold text-brand">Pengaturan PC Antrean</div>
        <div class="text-[12px] font-semibold text-muted">
          {{ info?.hostname }} · versi {{ info?.version }} · buka lagi kapan saja dengan
          <span class="kbd">Ctrl</span> + <span class="kbd">Shift</span> + <span class="kbd">F12</span>
        </div>
      </div>
    </header>

    <main class="mx-auto flex max-w-3xl flex-col gap-5 px-6 py-7">
      <section class="card p-6">
        <h2 class="mb-4 text-[18px] font-semibold">1. Peran PC ini</h2>
        <div class="grid grid-cols-3 gap-3">
          <label
            v-for="r in roles"
            :key="r"
            class="role flex cursor-pointer flex-col gap-2 rounded-btn border-2 p-4 transition-colors"
            :class="form.role === r ? 'border-brand bg-brand-tint' : 'border-line bg-card hover:border-slate-300'"
          >
            <input v-model="form.role" type="radio" name="role" :value="r" class="sr-only" />
            <component :is="ROLE_ICONS[r]" :size="26" :class="form.role === r ? 'text-brand' : 'text-muted'" />
            <span class="text-[15px] font-bold leading-tight">{{ ROLE_LABELS[r] }}</span>
            <span class="text-[11px] font-bold tracking-wider text-muted">{{ r }}</span>
          </label>
        </div>
      </section>

      <section class="card p-6">
        <h2 class="mb-4 text-[18px] font-semibold">2. Server database</h2>
        <label
          class="server-toggle mb-5 flex cursor-pointer items-start gap-3 rounded-btn border-2 p-4 transition-colors"
          :class="form.serverEnabled ? 'border-brand bg-brand-tint' : 'border-line'"
        >
          <input v-model="form.serverEnabled" type="checkbox" class="mt-1 size-4 accent-brand" />
          <Server :size="22" class="mt-0.5 shrink-0" :class="form.serverEnabled ? 'text-brand' : 'text-muted'" />
          <span>
            <span class="block text-[15px] font-bold">PC ini sebagai server database</span>
            <span class="block text-[13px] text-ink-soft">
              PostgreSQL bawaan aplikasi berjalan di PC ini. Cukup satu PC server untuk semua loket; PC ini harus
              selalu menyala selama jam layanan.
            </span>
          </span>
        </label>

        <div class="grid grid-cols-2 gap-4">
          <label class="col-span-2 flex flex-col gap-1.5 text-[13px] font-semibold text-ink-soft">
            Alamat IP server
            <input v-if="form.serverEnabled" class="field" value="127.0.0.1 (PC ini)" disabled />
            <input v-else v-model="form.host" class="field" placeholder="192.168.1.10" />
          </label>
          <label class="flex flex-col gap-1.5 text-[13px] font-semibold text-ink-soft">
            Port
            <input v-model.number="form.port" class="field" type="number" min="1" max="65535" />
          </label>
          <label class="flex flex-col gap-1.5 text-[13px] font-semibold text-ink-soft">
            Nama database
            <input v-model="form.database" class="field" placeholder="antrian_cu" />
          </label>
          <label class="flex flex-col gap-1.5 text-[13px] font-semibold text-ink-soft">
            Username
            <input v-model="form.user" class="field" placeholder="antrian" />
          </label>
          <label class="col-span-2 flex flex-col gap-1.5 text-[13px] font-semibold text-ink-soft">
            Password
            <input
              v-model="form.password"
              class="field"
              type="password"
              :placeholder="hasSavedPassword ? '•••••••• (tersimpan — kosongkan bila tidak diganti)' : ''"
            />
          </label>
        </div>

        <div class="row mt-5 flex flex-wrap items-center gap-4">
          <button type="button" class="btn btn-outline text-brand" :disabled="probing || !canProbe" @click="testConnection">
            <Server :size="18" />
            <template v-if="probing">{{ form.serverEnabled ? 'Menyalakan server…' : 'Menghubungkan…' }}</template>
            <template v-else>{{ form.serverEnabled ? 'Nyalakan server & siapkan database' : 'Tes koneksi & siapkan database' }}</template>
          </button>
          <span
            v-if="probe"
            class="flex items-center gap-1.5 text-[14px] font-semibold"
            :class="probe.ok ? 'ok text-serving' : 'err text-skipped'"
          >
            <CircleCheck v-if="probe.ok" :size="18" /><CircleAlert v-else :size="18" />{{ probe.message }}
          </span>
        </div>

        <div
          v-if="form.serverEnabled && probe?.ok"
          class="share mt-5 rounded-btn border-2 border-dashed border-brand/40 bg-brand-tint p-4 text-[14px] leading-relaxed select-text"
        >
          Di PC Kasir / Kredit / CS isi:
          <strong>{{ info?.ipAddresses.join(' atau ') || '(IP LAN tidak terdeteksi)' }}</strong>, port
          <strong>{{ form.port }}</strong>, database <strong>{{ form.database }}</strong>, username
          <strong>{{ form.user }}</strong>, dan password yang sama.
          <span class="mt-1 block text-ink-soft">
            Jika Windows menampilkan peringatan firewall untuk “postgres”, pilih Izinkan (Private network).
          </span>
        </div>
      </section>

      <section class="card p-6">
        <h2 class="mb-1 text-[18px] font-semibold">Identitas CU</h2>
        <p class="mb-4 text-[14px] text-ink-soft">
          Nama dan logo disimpan di server — berlaku untuk <strong>semua PC</strong> (layar depan, Kasir/CS, struk).
        </p>

        <p v-if="!identityLoaded" class="rounded-btn bg-waiting-tint p-4 text-[14px] text-ink-soft">
          Belum terhubung ke server database. Simpan pengaturan PC ini dulu, lalu buka Setup lagi
          (<span class="kbd">Ctrl</span>+<span class="kbd">Shift</span>+<span class="kbd">F12</span>) untuk mengatur nama & logo CU.
        </p>

        <template v-else>
          <!-- Pratinjau top bar -->
          <div class="mb-5 flex items-center gap-4 rounded-btn border border-line bg-canvas p-4">
            <OrgLogo :logo="identityLogo" :size="56" :icon-size="28" />
            <div class="min-w-0">
              <div class="truncate text-[24px] font-bold uppercase leading-tight tracking-tight text-brand">
                {{ identity.orgName || 'Nama CU' }}
              </div>
              <div class="truncate text-[12px] font-bold uppercase tracking-wider text-muted">{{ identity.orgSubtitle }}</div>
            </div>
          </div>

          <div class="grid grid-cols-2 gap-4">
            <label class="flex flex-col gap-1.5 text-[13px] font-semibold text-ink-soft">
              <span class="flex justify-between">Nama CU <span class="font-normal text-muted">{{ identity.orgName.length }}/{{ BRANDING_RULES.orgNameMax }}</span></span>
              <input v-model="identity.orgName" class="field" :maxlength="BRANDING_RULES.orgNameMax" placeholder="mis. CU Sejahtera Bersama" />
            </label>
            <label class="flex flex-col gap-1.5 text-[13px] font-semibold text-ink-soft">
              <span class="flex justify-between">Subjudul / cabang <span class="font-normal text-muted">{{ identity.orgSubtitle.length }}/{{ BRANDING_RULES.orgSubtitleMax }}</span></span>
              <input v-model="identity.orgSubtitle" class="field" :maxlength="BRANDING_RULES.orgSubtitleMax" placeholder="mis. Kantor Pelayanan Pontianak" />
            </label>
            <label class="col-span-2 flex flex-col gap-1.5 text-[13px] font-semibold text-ink-soft">
              <span class="flex justify-between">Teks berjalan (INFO) di layar depan <span class="font-normal text-muted">{{ identity.runningText.length }}/{{ BRANDING_RULES.runningTextMax }}</span></span>
              <textarea v-model="identity.runningText" class="field" rows="2" :maxlength="BRANDING_RULES.runningTextMax" />
            </label>
          </div>

          <div class="mt-5 flex flex-wrap items-start gap-5">
            <div class="flex flex-col items-start gap-2">
              <input ref="logoInput" type="file" accept="image/png,image/jpeg,image/webp" class="hidden" @change="onLogoPicked" />
              <button type="button" class="btn btn-outline text-brand" @click="logoInput?.click()">
                <ImageIcon :size="18" /> {{ identityLogo ? 'Ganti logo…' : 'Pilih logo…' }}
              </button>
              <button v-if="identityLogo" type="button" class="btn btn-ghost text-[14px] text-skipped" @click="removeLogo">Hapus logo</button>
            </div>
            <ul class="min-w-0 flex-1 list-disc space-y-0.5 pl-5 text-[13px] text-ink-soft">
              <li><strong>Format:</strong> PNG (disarankan, latar transparan), JPG, atau WebP — maks 2 MB.</li>
              <li><strong>Ukuran:</strong> minimal {{ BRANDING_RULES.logoMinPx }}×{{ BRANDING_RULES.logoMinPx }} px, disarankan 512×512 px.</li>
              <li><strong>Bentuk:</strong> persegi (perbandingan sisi maks 1 : {{ BRANDING_RULES.logoMaxRatio }}). Logo memanjang dipotong dulu.</li>
              <li>Aplikasi mengecilkan otomatis ke {{ BRANDING_RULES.logoStoredPx }}×{{ BRANDING_RULES.logoStoredPx }} px; di struk dicetak hitam-putih.</li>
            </ul>
          </div>

          <div class="mt-5 flex flex-wrap items-center gap-4">
            <button type="button" class="btn btn-primary" :disabled="savingIdentity || !!identityError" @click="saveIdentity">
              {{ savingIdentity ? 'Menyimpan…' : 'Simpan identitas CU' }}
            </button>
            <span v-if="identityError" class="text-[14px] font-semibold text-skipped">{{ identityError }}</span>
            <span
              v-else-if="identityMsg"
              class="identity-msg flex items-center gap-1.5 text-[14px] font-semibold"
              :class="identityMsg.ok ? 'text-serving' : 'text-skipped'"
            >
              <CircleCheck v-if="identityMsg.ok" :size="18" /><CircleAlert v-else :size="18" />{{ identityMsg.text }}
            </span>
          </div>
        </template>
      </section>

      <section v-if="form.role === 'CALLER'" class="card p-6">
        <h2 class="mb-4 text-[18px] font-semibold">3. Loket</h2>
        <p v-if="!probe?.ok" class="text-[14px] text-muted">Tes koneksi dulu untuk memuat daftar loket.</p>
        <select v-else v-model="form.counterId" class="field">
          <option :value="null" disabled>Pilih loket…</option>
          <option v-for="c in counters" :key="c.id" :value="c.id">{{ c.name }} — {{ c.serviceName }} ({{ c.prefix }})</option>
        </select>
      </section>

      <section v-if="form.role === 'DISPLAY'" class="card p-6">
        <h2 class="mb-2 text-[18px] font-semibold">3. Printer struk</h2>
        <p class="mb-4 text-[14px] text-ink-soft">
          Pilih printer thermal (driver Windows harus sudah terpasang). Struk dicetak otomatis setiap anggota
          mengambil nomor; panjang kertas menyesuaikan isi struk.
        </p>
        <div class="grid grid-cols-3 gap-4">
          <label class="col-span-2 flex flex-col gap-1.5 text-[13px] font-semibold text-ink-soft">
            Printer
            <select v-model="printer.name" class="field">
              <option :value="null">Tidak mencetak (anggota diminta mengingat nomor)</option>
              <option v-for="p in printers" :key="p.name" :value="p.name">{{ p.displayName }}</option>
            </select>
          </label>
          <div class="flex flex-col gap-1.5 text-[13px] font-semibold text-ink-soft">
            Lebar kertas
            <div class="flex gap-2">
              <label
                v-for="w in [58, 80] as const"
                :key="w"
                class="flex flex-1 cursor-pointer items-center justify-center rounded-btn border-2 py-2.5 text-[15px] font-bold"
                :class="printer.paperWidth === w ? 'border-brand bg-brand-tint text-brand' : 'border-line text-ink-soft'"
              >
                <input v-model="printer.paperWidth" type="radio" :value="w" class="sr-only" />{{ w }} mm
              </label>
            </div>
          </div>
        </div>
        <div class="mt-4 flex flex-wrap items-center gap-4">
          <button type="button" class="btn btn-outline text-brand" :disabled="testing || !printer.name" @click="testPrint">
            <Printer :size="18" /> {{ testing ? 'Mencetak…' : 'Cetak tes' }}
          </button>
          <button type="button" class="btn btn-ghost text-[14px]" @click="loadPrinters">Muat ulang daftar printer</button>
          <span
            v-if="testResult"
            class="flex items-center gap-1.5 text-[14px] font-semibold"
            :class="testResult.ok ? 'text-serving' : 'text-skipped'"
          >
            <CircleCheck v-if="testResult.ok" :size="18" /><CircleAlert v-else :size="18" />{{ testResult.text }}
          </span>
        </div>
      </section>

      <section v-if="form.role === 'DISPLAY'" class="card p-6">
        <h2 class="mb-2 text-[18px] font-semibold">4. Media promo layar depan</h2>
        <p class="text-[14px] text-ink-soft">
          Taruh gambar (JPG/PNG/WebP) atau video (MP4/WebM) di folder media PC ini. Diputar bergiliran sesuai urutan
          nama file (beri awalan 01_, 02_, …). Video diputar tanpa suara agar tidak bertabrakan dengan suara panggilan.
        </p>
        <div class="mt-4 flex flex-wrap items-center gap-3">
          <button type="button" class="btn btn-outline text-brand" @click="openMedia">
            <FolderOpen :size="18" /> Buka folder media
          </button>
          <code v-if="mediaPath" class="rounded-badge bg-canvas px-2 py-1 text-[13px] select-text">{{ mediaPath }}</code>
        </div>

        <div class="mt-6 border-t border-line pt-5">
          <h3 class="text-[15px] font-semibold">Gambar latar belakang</h3>
          <p class="mt-1 text-[14px] text-ink-soft">
            Tampil di belakang video promo, kartu panggilan, dan tombol. Disarankan 1920×1080 dan tidak terlalu ramai
            agar tulisan tetap mudah dibaca.
          </p>
          <div class="mt-4 flex flex-wrap items-start gap-5">
            <div
              class="flex aspect-video w-64 shrink-0 items-center justify-center overflow-hidden rounded-btn border border-line bg-canvas bg-cover bg-center text-[13px] text-muted"
              :style="background ? { backgroundImage: `url('${background}')` } : undefined"
            >
              <span v-if="!background">Tanpa gambar latar</span>
            </div>
            <div class="flex flex-col items-start gap-2">
              <button type="button" class="btn btn-outline text-brand" @click="chooseBackground">
                <ImageIcon :size="18" /> {{ background ? 'Ganti gambar…' : 'Pilih gambar…' }}
              </button>
              <button v-if="background" type="button" class="btn btn-ghost text-[14px] text-skipped" @click="clearBackground">
                Hapus gambar latar
              </button>
              <span v-if="backgroundError" class="text-[14px] font-semibold text-skipped">{{ backgroundError }}</span>
            </div>
          </div>
        </div>
      </section>

      <section v-if="form.role === 'DISPLAY'" class="card p-6">
        <h2 class="mb-2 flex items-center gap-2 text-[18px] font-semibold"><Volume2 :size="20" class="text-brand" /> 5. Suara panggilan</h2>
        <p class="text-[14px] text-ink-soft">
          Panggilan dirangkai dari rekaman per kata, mis. “bel · nomor antrean · A · seratus · dua · puluh · tiga ·
          silakan menuju · kasir · satu”. Taruh rekaman Anda di folder rekaman dengan nama file sesuai
          <code>DAFTAR-FILE.txt</code>; file yang belum ada memakai suara bawaan.
        </p>
        <div
          class="mt-4 flex flex-wrap gap-2 text-[13px] font-bold"
        >
          <span class="rounded-badge bg-serving-tint px-2.5 py-1 text-serving">{{ audioCount.custom }} rekaman sendiri</span>
          <span class="rounded-badge bg-waiting-tint px-2.5 py-1 text-waiting">{{ audioCount.bundled }} suara bawaan</span>
          <span v-if="audioCount.missing" class="rounded-badge bg-skipped-tint px-2.5 py-1 text-skipped">{{ audioCount.missing }} belum ada</span>
          <span class="rounded-badge bg-brand-tint px-2.5 py-1 text-brand">+ {{ audioCount.wholeNumbers }} bilangan utuh (12–99)</span>
        </div>
        <div class="mt-4 flex flex-wrap items-center gap-3">
          <button type="button" class="btn btn-outline text-brand" @click="testVoice"><Volume2 :size="18" /> Tes suara (A123 → Kasir 1)</button>
          <button type="button" class="btn btn-outline text-brand" @click="openAudio"><FolderOpen :size="18" /> Buka folder rekaman</button>
          <button type="button" class="btn btn-ghost text-[14px]" @click="loadAudioStatus">Periksa ulang file</button>
          <button type="button" class="btn btn-ghost text-[14px]" @click="showAudioList = !showAudioList">
            {{ showAudioList ? 'Sembunyikan' : 'Lihat' }} daftar kata
          </button>
        </div>
        <code v-if="audioPath" class="mt-3 inline-block rounded-badge bg-canvas px-2 py-1 text-[13px] select-text">{{ audioPath }}</code>
        <ul v-if="showAudioList" class="audio-list mt-4 grid max-h-72 grid-cols-2 gap-x-4 overflow-auto rounded-btn border border-line p-2">
          <li v-for="f in audioList" :key="f.key" class="flex items-center justify-between gap-2 border-b border-line/60 px-2 py-1.5 text-[13px]">
            <span class="min-w-0 truncate"><code class="font-bold">{{ f.key }}</code> <span class="text-muted">· {{ f.say }}</span></span>
            <span class="flex shrink-0 items-center gap-2">
              <span
                class="rounded-badge px-1.5 py-0.5 text-[11px] font-bold uppercase"
                :class="{
                  'bg-serving-tint text-serving': f.source === 'custom',
                  'bg-waiting-tint text-waiting': f.source === 'bundled',
                  'bg-skipped-tint text-skipped': f.source === 'missing'
                }"
              >{{ f.source === 'custom' ? 'rekaman' : f.source === 'bundled' ? 'bawaan' : 'tidak ada' }}</span>
              <button type="button" class="rounded-full p-1 text-brand hover:bg-brand-tint" :disabled="f.source === 'missing'" :aria-label="`Putar ${f.key}`" @click="playWord(f.key)">
                <Play :size="14" />
              </button>
            </span>
          </li>
        </ul>
      </section>

      <UpdatePanel />

      <section class="card p-6">
        <h2 class="mb-4 flex items-center gap-2 text-[18px] font-semibold"><KeyRound :size="20" class="text-brand" /> Keamanan & start otomatis</h2>
        <label class="flex cursor-pointer items-start gap-3 text-[14px]">
          <input v-model="autoStart" type="checkbox" class="mt-1 size-4 accent-brand" />
          <span>
            <span class="block font-bold">Jalankan otomatis saat Windows menyala</span>
            <span class="block text-ink-soft">Disarankan untuk PC depan dan PC server agar antrean langsung siap setiap pagi.</span>
          </span>
        </label>

        <div class="mt-5 grid grid-cols-2 gap-4">
          <label class="flex flex-col gap-1.5 text-[13px] font-semibold text-ink-soft">
            {{ hasPin ? 'Ganti PIN admin' : 'PIN admin (opsional)' }}
            <input
              v-model="pin"
              class="field"
              type="password"
              inputmode="numeric"
              maxlength="8"
              placeholder="4–8 angka"
              :disabled="clearPin"
            />
            <span v-if="!pinValid" class="text-skipped">PIN harus 4–8 angka.</span>
          </label>
          <div class="text-[13px] leading-relaxed text-ink-soft">
            Bila diisi, membuka Setup dari layar antrean (<span class="kbd">Ctrl</span>+<span class="kbd">Shift</span>+<span class="kbd">F12</span>
            atau tekan lama logo 3 detik) harus memasukkan PIN.
            <label v-if="hasPin" class="mt-2 flex cursor-pointer items-center gap-2 font-semibold text-skipped">
              <input v-model="clearPin" type="checkbox" class="size-4 accent-skipped" /> Hapus PIN
            </label>
          </div>
        </div>
      </section>

      <footer class="flex items-center justify-end gap-4">
        <button v-if="config?.role" type="button" class="btn btn-ghost mr-auto text-skipped" @click="quitApp">
          <Power :size="18" /> Keluar aplikasi
        </button>
        <span v-if="saveError" class="text-[14px] font-semibold text-skipped">{{ saveError }}</span>
        <button type="button" class="btn btn-primary px-8" :disabled="!canSave || saving" @click="save">
          {{ saving ? 'Menyimpan…' : 'Simpan & jalankan' }}
        </button>
      </footer>
    </main>
  </div>
</template>

