'use client'

import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { GlassCard } from '@/components/liquid-glass/glass-card'
import { DEFAULT_GLASS_OPTICS, readGlassOptics, type GlassOpticsState } from './GlassDisplayPopover'

interface GlassSurfaceCardProps {
  children?: ReactNode
  className?: string
  style?: CSSProperties
  live?: boolean
}

export default function GlassSurfaceCard({
  children,
  className = '',
  style,
  live = false,
}: GlassSurfaceCardProps) {
  const [opticsState, setOpticsState] = useState<GlassOpticsState>(DEFAULT_GLASS_OPTICS)

  useEffect(() => {
    setOpticsState(readGlassOptics())
    const handler = (e: Event) => {
      const custom = e as CustomEvent<GlassOpticsState>
      if (custom.detail) {
        setOpticsState(custom.detail)
      }
    }
    window.addEventListener('twilight:glass-optics', handler)
    return () => window.removeEventListener('twilight:glass-optics', handler)
  }, [])

  const cardOptics = useMemo(
    () => ({
      refraction: opticsState.refraction / 100,
    }),
    [opticsState.refraction],
  )

  return (
    <GlassCard
      blur={opticsState.blur}
      tint={opticsState.tint / 100}
      live={live}
      optics={cardOptics}
      className={className}
      style={style}
    >
      {children}
    </GlassCard>
  )
}
