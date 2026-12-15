'use client'

import { useEffect, useMemo, useState } from 'react'
import { GlassTabs, type GlassTabOption } from '@/components/liquid-glass/glass-tabs'
import { navigateToPage } from '@utils/navigation'

export interface DockNavItem {
  name: string
  url: string
  external?: boolean
}

interface GlassDockNavProps {
  items: DockNavItem[]
  initialPath?: string
}

function normalizePath(p: string): string {
  if (!p) return '/'
  const cleaned = p.replace(/\/+$/, '')
  return cleaned === '' ? '/' : cleaned
}

function matchActiveValue(pathname: string, items: DockNavItem[]): string {
  const current = normalizePath(pathname)
  for (const item of items) {
    if (item.external) continue
    const target = normalizePath(item.url)
    if (target === '/' && current === '/') return item.url
    if (target !== '/' && (current === target || current.startsWith(`${target}/`))) {
      return item.url
    }
  }
  return items[0]?.url ?? '/'
}

export default function GlassDockNav({ items, initialPath = '/' }: GlassDockNavProps) {
  const [active, setActive] = useState<string>(() => matchActiveValue(initialPath, items))

  useEffect(() => {
    const sync = () => {
      setActive(matchActiveValue(window.location.pathname, items))
    }
    sync()
    type SwupHooks = { on: (e: string, cb: () => void) => void; off?: (e: string, cb: () => void) => void }
    let boundHooks: SwupHooks | null = null
    const bindSwup = () => {
      const hooks = (window as unknown as { swup?: { hooks?: SwupHooks } }).swup?.hooks
      // Register the hook only once per swup instance to avoid piling up duplicate callbacks.
      if (!hooks || hooks === boundHooks) return
      boundHooks?.off?.('page:view', sync)
      hooks.on('page:view', sync)
      boundHooks = hooks
    }
    bindSwup()
    document.addEventListener('swup:enable', bindSwup)
    window.addEventListener('popstate', sync)
    document.addEventListener('twilight:page:loaded', sync)
    return () => {
      boundHooks?.off?.('page:view', sync)
      document.removeEventListener('swup:enable', bindSwup)
      window.removeEventListener('popstate', sync)
      document.removeEventListener('twilight:page:loaded', sync)
    }
  }, [items])

  const options = useMemo<GlassTabOption<string>[]>(
    () =>
      items.map((item) => ({
        value: item.url,
        label: item.name,
        'aria-label': item.name,
      })),
    [items],
  )

  const handleSelect = (url: string) => {
    setActive(url)
    const target = items.find((i) => i.url === url)
    if (!target) return
    if (target.external) {
      window.open(target.url, '_blank', 'noopener,noreferrer')
      return
    }
    navigateToPage(target.url)
  }

  return (
    <GlassTabs
      aria-label="主导航"
      size="md"
      options={options}
      value={active}
      onValueChange={handleSelect}
    />
  )
}
