<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Landmark } from 'lucide-vue-next'
import type { MediaItem } from '@shared/api'
import OrgLogo from '@renderer/components/OrgLogo.vue'

defineProps<{ orgName: string; orgSubtitle: string; logo: string | null }>()

const IMAGE_MS = 8000
const RELOAD_MS = 60_000

const items = ref<MediaItem[]>([])
const index = ref(0)
const current = computed(() => items.value[index.value] ?? null)
let imageTimer: ReturnType<typeof setTimeout> | null = null
let reloadTimer: ReturnType<typeof setInterval> | null = null

async function load(): Promise<void> {
  try {
    const list = await window.api.media.list()
    // Jangan ganggu slide yang sedang tampil bila isi folder tidak berubah.
    if (list.map((m) => m.name).join('|') === items.value.map((m) => m.name).join('|')) return
    items.value = list
    index.value = 0
  } catch {
    items.value = []
  }
}

function next(): void {
  if (items.value.length === 0) return
  index.value = (index.value + 1) % items.value.length
}

// Gambar berganti tiap 8 detik; video berganti saat selesai diputar.
watch(
  current,
  (item) => {
    if (imageTimer) clearTimeout(imageTimer)
    if (item?.kind === 'image' && items.value.length > 1) imageTimer = setTimeout(next, IMAGE_MS)
  },
  { immediate: true }
)

function onVideoEnded(): void {
  if (items.value.length > 1) next()
}

onMounted(() => {
  load()
  reloadTimer = setInterval(load, RELOAD_MS)
})
onBeforeUnmount(() => {
  if (imageTimer) clearTimeout(imageTimer)
  if (reloadTimer) clearInterval(reloadTimer)
})
</script>

<template>
  <!-- Tepat 16:9 agar video/gambar 1920×1080 tampil penuh tanpa terpotong -->
  <section class="relative aspect-video w-full shrink-0 overflow-hidden rounded-card bg-ink shadow-tier2">
    <Transition
      enter-active-class="transition-opacity duration-700"
      leave-active-class="transition-opacity duration-700 absolute inset-0"
      enter-from-class="opacity-0"
      leave-to-class="opacity-0"
    >
      <img
        v-if="current?.kind === 'image'"
        :key="current.url"
        :src="current.url"
        class="absolute inset-0 size-full object-cover"
        alt=""
        @error="next"
      />
      <video
        v-else-if="current?.kind === 'video'"
        :key="current.url"
        :src="current.url"
        class="absolute inset-0 size-full object-cover"
        autoplay
        muted
        playsinline
        :loop="items.length === 1"
        @ended="onVideoEnded"
        @error="next"
      />
      <!-- Tanpa media: panel identitas CU -->
      <div
        v-else
        class="absolute inset-0 flex flex-col items-center justify-center bg-linear-to-br from-brand via-brand-strong to-ink px-16 text-center text-white"
      >
        <div class="pointer-events-none absolute -right-16 -bottom-16 size-96 rounded-full bg-white/10 blur-2xl" />
        <div class="pointer-events-none absolute top-0 left-1/4 size-[28rem] rounded-full bg-svc-a/20 blur-3xl" />
        <OrgLogo v-if="logo" :logo="logo" :size="144" :icon-size="64" radius="1.75rem" class="relative mb-8" />
        <div v-else class="relative mb-8 flex size-28 items-center justify-center rounded-3xl bg-white/15 shadow-inner">
          <Landmark :size="64" />
        </div>
        <div class="relative text-[22px] font-bold uppercase tracking-[0.2em] text-white/70">Selamat datang di</div>
        <div class="relative mt-2 text-[64px] font-bold leading-tight tracking-tight">{{ orgName }}</div>
        <div v-if="orgSubtitle" class="relative mt-3 text-[26px] font-semibold text-white/80">{{ orgSubtitle }}</div>
        <div class="relative mt-10 rounded-full bg-white/15 px-8 py-3 text-[22px] font-semibold">
          Silakan ambil nomor antrean di layar sebelah kanan
        </div>
      </div>
    </Transition>
  </section>
</template>
