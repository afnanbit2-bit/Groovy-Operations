import { onBeforeUnmount, onMounted, ref } from 'vue'

// One toast at a time (mock: MOCK.toast). Shown by the shell.
export const toastText = ref('')
let toastTimer: ReturnType<typeof setTimeout> | null = null
export function useToast() {
  return (msg: string) => {
    toastText.value = msg
    if (toastTimer) clearTimeout(toastTimer)
    toastTimer = setTimeout(() => (toastText.value = ''), 2200)
  }
}

export const PHONE_QUERY = '(max-width: 760px)'

/** True under 760px wide (the mock's phone breakpoint). Without matchMedia (tests) it is false. */
export function useIsPhone() {
  const phone = ref(typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia(PHONE_QUERY).matches)
  let mq: MediaQueryList | null = null
  const on = (e: MediaQueryListEvent) => (phone.value = e.matches)
  onMounted(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return
    mq = window.matchMedia(PHONE_QUERY)
    phone.value = mq.matches
    mq.addEventListener('change', on)
  })
  onBeforeUnmount(() => mq?.removeEventListener('change', on))
  return phone
}
