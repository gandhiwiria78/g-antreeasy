import { onScopeDispose, ref, type Ref } from 'vue'

// Satu timer untuk semua komponen yang butuh jam berjalan.
const now = ref(new Date())
let users = 0
let timer: ReturnType<typeof setInterval> | null = null

export function useNow(): Ref<Date> {
  users++
  if (!timer) timer = setInterval(() => (now.value = new Date()), 1000)
  onScopeDispose(() => {
    users--
    if (users === 0 && timer) {
      clearInterval(timer)
      timer = null
    }
  })
  return now
}
