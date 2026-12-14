'use client'

import { useEffect, useState } from 'react'
import {
  GlassPopover,
  GlassPopoverClose,
  GlassPopoverContent,
  GlassPopoverTitle,
  GlassPopoverTrigger,
} from '@/components/liquid-glass/glass-popover'
import { RangeSlider } from '@/components/liquid-glass/controls/RangeSlider'
import { Switch } from '@/components/liquid-glass/controls/Switch'
import { getDefaultHue, getHue, setHue } from '@utils/hue'
import { isSnowEnabled, setSnowEnabled } from '@utils/snowfall'

export interface GlassOpticsState {
  blur: number
  tint: number
  refraction: number
}

const STORAGE_KEY = 'twilight-glass-optics'

export const DEFAULT_GLASS_OPTICS: GlassOpticsState = {
  blur: 4,
  tint: 62,
  refraction: 100,
}

export function readGlassOptics(): GlassOpticsState {
  if (typeof window === 'undefined') return { ...DEFAULT_GLASS_OPTICS }
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return { ...DEFAULT_GLASS_OPTICS }
    const parsed = JSON.parse(raw) as Partial<GlassOpticsState>
    return {
      blur: Math.min(20, Math.max(0, Number(parsed.blur ?? DEFAULT_GLASS_OPTICS.blur))),
      tint: Math.min(92, Math.max(25, Number(parsed.tint ?? DEFAULT_GLASS_OPTICS.tint))),
      refraction: Math.min(180, Math.max(0, Number(parsed.refraction ?? DEFAULT_GLASS_OPTICS.refraction))),
    }
  } catch {
    return { ...DEFAULT_GLASS_OPTICS }
  }
}

function broadcastGlassOptics(state: GlassOpticsState) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  } catch {
    // ignore storage errors
  }
  window.dispatchEvent(new CustomEvent<GlassOpticsState>('twilight:glass-optics', { detail: state }))
}

export default function GlassDisplayPopover() {
  const defaultHue = getDefaultHue()
  const [hueValue, setHueValue] = useState<number>(defaultHue)
  const [optics, setOptics] = useState<GlassOpticsState>(DEFAULT_GLASS_OPTICS)
  const [snowOn, setSnowOn] = useState<boolean>(true)
  const [isDark, setIsDark] = useState<boolean>(true)
  const [mounted, setMounted] = useState<boolean>(false)

  useEffect(() => {
    setHueValue(getHue())
    setOptics(readGlassOptics())
    setSnowOn(isSnowEnabled())
    const syncDark = () => setIsDark(document.documentElement.classList.contains('dark'))
    syncDark()
    const obs = new MutationObserver(syncDark)
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    setMounted(true)
    return () => obs.disconnect()
  }, [])

  useEffect(() => {
    if (!mounted) return
    setHue(hueValue)
  }, [hueValue, mounted])

  useEffect(() => {
    if (!mounted) return
    broadcastGlassOptics(optics)
  }, [optics, mounted])

  const handleSnowChange = (checked: boolean) => {
    setSnowOn(checked)
    setSnowEnabled(checked)
  }

  const handleReset = () => {
    setHueValue(defaultHue)
    setOptics({ ...DEFAULT_GLASS_OPTICS })
    handleSnowChange(true)
  }

  return (
    <GlassPopover from="top">
      <GlassPopoverTrigger
        aria-label="外观与液态折射设置"
        className="!h-10 !w-10 !px-0"
      >
        <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="13.5" cy="6.5" r=".5" fill="currentColor" />
          <circle cx="17.5" cy="10.5" r=".5" fill="currentColor" />
          <circle cx="8.5" cy="7.5" r=".5" fill="currentColor" />
          <circle cx="6.5" cy="12.5" r=".5" fill="currentColor" />
          <path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z" />
        </svg>
      </GlassPopoverTrigger>

      <GlassPopoverContent over="edge" side="bottom" align="end" sideOffset={10} className="w-80">
        <GlassPopoverTitle>外观与液态折射</GlassPopoverTitle>

        <div className="flex flex-col gap-3">
          <RangeSlider
            label="主题色相"
            min={0}
            max={360}
            step={5}
            size="sm"
            showValue
            theme={isDark ? 'dark' : 'light'}
            value={hueValue}
            onChange={setHueValue}
          />
          <RangeSlider
            label="液态折射强度"
            min={0}
            max={180}
            step={5}
            size="sm"
            showValue
            theme={isDark ? 'dark' : 'light'}
            value={optics.refraction}
            onChange={(refraction) => setOptics((prev) => ({ ...prev, refraction }))}
          />
          <RangeSlider
            label="玻璃模糊度 (px)"
            min={0}
            max={20}
            step={1}
            size="sm"
            showValue
            theme={isDark ? 'dark' : 'light'}
            value={optics.blur}
            onChange={(blur) => setOptics((prev) => ({ ...prev, blur }))}
          />
          <RangeSlider
            label="玻璃着色深度 (%)"
            min={25}
            max={92}
            step={1}
            size="sm"
            showValue
            theme={isDark ? 'dark' : 'light'}
            value={optics.tint}
            onChange={(tint) => setOptics((prev) => ({ ...prev, tint }))}
          />
          <div className="pt-1 border-t border-black/10 dark:border-white/10">
            <Switch
              label="圣诞飘雪特效"
              size="sm"
              labelSide="left"
              color="#38bdf8"
              theme={isDark ? 'dark' : 'light'}
              checked={snowOn}
              onChange={handleSnowChange}
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={handleReset}
            className="h-9 px-3 rounded-full text-xs font-medium text-neutral-600 dark:text-neutral-300 hover:bg-black/5 dark:hover:bg-white/10 transition cursor-pointer"
          >
            恢复默认
          </button>
          <GlassPopoverClose variant="solid">完成</GlassPopoverClose>
        </div>
      </GlassPopoverContent>
    </GlassPopover>
  )
}
