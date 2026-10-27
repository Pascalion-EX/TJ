import { useSyncExternalStore } from 'react'

function subscribe(listener) {
  window.addEventListener('popstate', listener)
  return () => window.removeEventListener('popstate', listener)
}

export function usePathname() {
  return useSyncExternalStore(
    subscribe,
    () => window.location.pathname.replace(/\/$/, '') || '/',
  )
}

export function navigate(path, { replace = false } = {}) {
  if (window.location.pathname === path) return
  window.history[replace ? 'replaceState' : 'pushState'](null, '', path)
  window.dispatchEvent(new PopStateEvent('popstate'))
}
