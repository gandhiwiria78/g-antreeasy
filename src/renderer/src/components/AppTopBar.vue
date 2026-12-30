<script setup lang="ts">
import { storeToRefs } from 'pinia'
import { requestSetup } from '@renderer/composables/useSetupAccess'
import { useQueueStore } from '@renderer/stores/queue'
import LanPill from './LanPill.vue'
import LiveClock from './LiveClock.vue'
import OrgLogo from './OrgLogo.vue'

/** translucent: di atas gambar latar, top bar dibuat kaca buram agar latar tetap terasa. */
withDefaults(defineProps<{ size?: 'md' | 'lg'; translucent?: boolean }>(), { size: 'md', translucent: false })
const { branding, logo } = storeToRefs(useQueueStore())

// Jalan masuk tersembunyi ke Setup untuk layar sentuh tanpa keyboard: tekan lama logo 3 detik.
const HOLD_MS = 3000
let hold: ReturnType<typeof setTimeout> | null = null
function holdStart(e: PointerEvent): void {
  holdCancel()
  // Pointer capture: jari yang sedikit bergeser (atau layar yang bergeser) tidak membatalkan hitungan.
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  hold = setTimeout(() => void requestSetup(), HOLD_MS)
}
function holdCancel(): void {
  if (hold) clearTimeout(hold)
  hold = null
}
</script>

<template>
  <header
    class="flex shrink-0 items-center justify-between gap-6 shadow-[0_1px_8px_rgb(0_0_0/0.04)]"
    :class="[size === 'lg' ? 'h-24 px-8' : 'h-18 px-6', translucent ? 'glass' : 'bg-card']"
  >
    <div class="flex max-w-[520px] min-w-0 shrink-0 items-center gap-4">
      <div
        data-setup-hold
        @pointerdown="holdStart"
        @pointerup="holdCancel"
        @pointercancel="holdCancel"
        @contextmenu.prevent
      >
        <OrgLogo :logo="logo" :size="size === 'lg' ? 64 : 44" :icon-size="size === 'lg' ? 32 : 24" />
      </div>
      <div class="min-w-0">
        <div
          class="truncate font-bold uppercase leading-tight tracking-tight text-brand"
          :class="size === 'lg' ? 'text-[30px]' : 'text-[22px]'"
        >
          {{ branding.orgName }}
        </div>
        <div
          v-if="branding.orgSubtitle"
          class="truncate font-bold uppercase tracking-wider text-muted"
          :class="size === 'lg' ? 'text-[13px]' : 'text-[11px]'"
        >
          {{ branding.orgSubtitle }}
        </div>
      </div>
    </div>
    <!-- Ruang tengah (mis. teks berjalan di layar depan) -->
    <div class="min-w-0 flex-1"><slot name="center" /></div>
    <div class="flex shrink-0 items-center gap-6">
      <slot />
      <LanPill :size="size" />
      <LiveClock :size="size" />
    </div>
  </header>
</template>
