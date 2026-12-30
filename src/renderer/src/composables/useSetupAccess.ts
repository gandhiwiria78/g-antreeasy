import { ref } from 'vue'

/** Dialog PIN admin terbuka (dipicu Ctrl+Shift+F12 dari main atau tekan lama logo). */
export const pinDialogOpen = ref(false)

export async function requestSetup(): Promise<void> {
  if ((await window.api.app.openSetup()) === 'pin-required') pinDialogOpen.value = true
}
