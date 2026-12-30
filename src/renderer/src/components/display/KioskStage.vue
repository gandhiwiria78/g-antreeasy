<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'

// Layar didesain tetap 1920×1080 lalu diskalakan agar pas di TV berapa pun resolusinya
// (mis. 1366×768), tanpa scroll dan tanpa mengubah tata letak.
const WIDTH = 1920
const HEIGHT = 1080

defineProps<{ background?: string | null }>()

const transform = ref('')

function fit(): void {
  const scale = Math.min(window.innerWidth / WIDTH, window.innerHeight / HEIGHT)
  const x = (window.innerWidth - WIDTH * scale) / 2
  const y = (window.innerHeight - HEIGHT * scale) / 2
  transform.value = `translate(${x}px, ${y}px) scale(${scale})`
}

onMounted(() => {
  fit()
  window.addEventListener('resize', fit)
})
onBeforeUnmount(() => window.removeEventListener('resize', fit))
</script>

<template>
  <!-- Gambar latar menutupi seluruh layar, termasuk sisi kosong bila rasio TV bukan 16:9 -->
  <div
    class="fixed inset-0 overflow-hidden bg-canvas bg-cover bg-center"
    :style="background ? { backgroundImage: `url('${background}')` } : undefined"
  >
    <div class="absolute left-0 top-0 origin-top-left" :style="{ width: `${WIDTH}px`, height: `${HEIGHT}px`, transform }">
      <slot />
    </div>
  </div>
</template>
