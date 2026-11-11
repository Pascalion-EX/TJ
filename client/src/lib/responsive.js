import { useCallback, useSyncExternalStore } from 'react'

const PHONE_QUERY =
  '(max-width: 700px), (max-height: 500px) and (pointer: coarse)'

export function usePhoneLayout() {
  const subscribe = useCallback((onChange) => {
    const media = window.matchMedia(PHONE_QUERY)
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(PHONE_QUERY).matches,
    () => false,
  )
}
