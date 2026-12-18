// Leaving the portal for the main app. "/" is the main app on the same origin; same-tab navigation, never a new
// tab (a session-persistence sign-in is not shared with a new tab).
export const EXIT_FADE_MS = 550

export const nav = {
  assign: (url: string) => window.location.assign(url),
  replace: (url: string) => window.location.replace(url),
}

type Listener = (on: boolean) => void
let listener: Listener | null = null
export function onExitFade(fn: Listener | null) {
  listener = fn
}

function reducedMotion(): boolean {
  try {
    return !!window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}

/** Fade the page to the main app's page colour, then navigate to the main app. */
export function goToMainApp(opts: { fade?: boolean } = {}) {
  const fade = opts.fade !== false && !!listener && !reducedMotion()
  if (!fade) {
    nav.assign('/')
    return
  }
  listener?.(true)
  setTimeout(() => nav.assign('/'), EXIT_FADE_MS + 60)
}

/** No session: send the person to the main app's sign-in. */
export function redirectToSignIn() {
  nav.replace('/')
}
