<script setup lang="ts">
import { ArrowRight, Clock, Hourglass, Volume2 } from 'lucide-vue-next'
import { serviceTone, type RecentCall } from '@shared/queue'
import { formatTime, OFFICE_TZ_LABEL } from '@renderer/lib/format'

defineProps<{ call: RecentCall | null; speaking?: boolean }>()
</script>

<template>
  <!-- :key = logId → elemen dibuat ulang tiap panggilan baru/ulang sehingga animasi kilat berulang -->
  <section
    v-if="call"
    :key="call.logId"
    class="relative flex shrink-0 flex-col gap-3 overflow-hidden rounded-card border-2 border-(--tone) bg-card p-6 shadow-tier2 animate-call-flash"
    :class="serviceTone(call.prefix)"
  >
    <div class="flex items-center justify-between gap-3">
      <span class="inline-flex shrink-0 items-center gap-2 rounded-full bg-called px-4 py-1.5 text-[14px] font-bold uppercase tracking-wider text-white">
        <Volume2 :size="20" :class="speaking ? 'animate-bounce' : 'animate-pulse-slow'" /> Sedang dipanggil
      </span>
      <span class="truncate text-[13px] font-bold uppercase tracking-wider text-muted">{{ call.serviceName }}</span>
    </div>

    <div>
      <div class="text-[13px] font-bold uppercase tracking-[0.2em] text-(--tone-strong)">Nomor antrean</div>
      <div class="num text-[132px] leading-[1] tracking-[-0.04em] text-(--tone)">{{ call.code }}</div>
    </div>

    <div class="flex items-center gap-4 rounded-btn bg-(--tone-tint) p-3 pr-4">
      <div class="flex size-14 shrink-0 items-center justify-center rounded-full bg-card text-(--tone)">
        <ArrowRight :size="34" :stroke-width="2.5" />
      </div>
      <div class="min-w-0">
        <div class="text-[13px] font-bold uppercase tracking-[0.2em] text-ink-soft">Silakan menuju</div>
        <div class="truncate text-[36px] font-bold uppercase leading-tight tracking-tight text-(--tone-strong)">
          {{ call.counterName }}
        </div>
        <div v-if="call.counterDescription" class="truncate text-[15px] font-semibold text-ink-soft">
          {{ call.counterDescription }}
        </div>
      </div>
    </div>

    <div class="flex flex-wrap items-center justify-between gap-2 text-[15px] text-ink-soft">
      <span class="flex items-center gap-2">
        <Clock :size="17" class="text-brand" />
        Waktu panggil <strong class="num text-[17px] text-ink">{{ formatTime(call.calledAt) }} {{ OFFICE_TZ_LABEL }}</strong>
      </span>
      <span
        v-if="call.callCount > 1"
        class="rounded-badge bg-called-tint px-3 py-1 text-[12px] font-bold uppercase tracking-wider text-called"
      >
        Panggilan ke-{{ call.callCount }}
      </span>
    </div>
  </section>

  <section v-else class="flex shrink-0 flex-col items-center justify-center gap-3 rounded-card border border-line bg-card p-10 text-center shadow-tier1">
    <Hourglass :size="44" class="text-muted" />
    <div class="text-[28px] font-bold text-ink">Belum ada panggilan</div>
    <div class="text-[17px] text-muted">Nomor yang dipanggil akan tampil di sini</div>
  </section>
</template>
