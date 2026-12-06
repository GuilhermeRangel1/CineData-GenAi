import { useEffect, useState } from 'react'

export const MOBILE_LAYOUT_QUERY = '(max-width: 767px), (max-width: 1000px) and (max-height: 500px) and (orientation: landscape) and (pointer: coarse)'

export function useCatalogMobile() {
  const [mobile, setMobile] = useState(() => window.matchMedia?.(MOBILE_LAYOUT_QUERY).matches ?? false)
  useEffect(() => {
    const viewport = window.matchMedia?.(MOBILE_LAYOUT_QUERY)
    if (!viewport) return
    const update = () => setMobile(viewport.matches)
    viewport.addEventListener?.('change', update)
    return () => viewport.removeEventListener?.('change', update)
  }, [])
  return mobile
}
