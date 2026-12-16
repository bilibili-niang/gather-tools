import { ref, provide } from 'vue'

export interface SnackbarState {
  show: boolean
  message: string
  color: string
  icon: string
  timeout: number
}

export type SnackbarType = 'success' | 'error' | 'warning' | 'info'

export function useSnackbar() {
  const snackbar = ref<SnackbarState>({
    show: false,
    message: '',
    color: 'info',
    icon: 'mdi-information',
    timeout: 3000
  })

  function showSnackbar(message: string, type: SnackbarType = 'info') {
    const config: Record<SnackbarType, { color: string; icon: string }> = {
      success: { color: 'success', icon: 'mdi-check-circle' },
      error: { color: 'error', icon: 'mdi-alert-circle' },
      warning: { color: 'warning', icon: 'mdi-alert' },
      info: { color: 'info', icon: 'mdi-information' }
    }

    snackbar.value = {
      show: true,
      message,
      color: config[type].color,
      icon: config[type].icon,
      timeout: type === 'error' ? 5000 : 3000
    }
  }

  function hideSnackbar() {
    snackbar.value.show = false
  }

  provide('showSnackbar', showSnackbar)

  return {
    snackbar,
    showSnackbar,
    hideSnackbar
  }
}
