import { useCallback, useEffect, useRef, useState } from 'react'
import { DRO } from './DRO'
import { TabletJogPad } from './JogPad'
import { CollapsibleOverrides } from './CollapsibleOverrides'
import { TabletAccordion } from './TabletAccordion'
import { TabletCompactLandscapeLayout } from './TabletCompactLandscapeLayout'
import { PluginFrame } from './PluginFrame'
import { ResizeHandle } from './ResizeHandle'
import type { Plugin } from '../types'
import type { TabletTabId } from '../lib/tabletTabs'
import { useIsCompactLandscape } from '../lib/viewport'

interface TabletMainShellProps {
  tabletTab: TabletTabId
  setTabletTab: (tab: TabletTabId) => void
  onLaunchPanel?: (plugin: Plugin) => void
  jogPlugin: Plugin | null
  onCloseJogPlugin: () => void
  workspacePlugin: Plugin | null
  onCloseWorkspacePlugin: () => void
  controlsPlugin: Plugin | null
  onCloseControlsPlugin: () => void
}

const STORAGE_KEY = 'fluidui-tablet-left-pct'
const DEFAULT_LEFT_PCT = 36
const MIN_LEFT_PCT = 28
const MAX_LEFT_PCT = 65

function loadLeftPct(): number {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const val = parseFloat(raw)
      if (Number.isFinite(val) && val >= MIN_LEFT_PCT && val <= MAX_LEFT_PCT) {
        return val
      }
    }
  } catch { /* ignore */ }
  return DEFAULT_LEFT_PCT
}

function TabletLeftColumn({
  jogPlugin,
  onCloseJogPlugin,
  leftPct,
  collapsed,
  dragging,
}: {
  jogPlugin: Plugin | null
  onCloseJogPlugin: () => void
  leftPct: number
  collapsed: boolean
  dragging: boolean
}) {
  const contentDirection = typeof document === 'undefined' ? 'ltr' : (document.documentElement.dir || 'ltr')
  const widthVal = collapsed ? '0%' : `${leftPct}%`
  return (
    <div
      className="tablet-left-col-shell portrait:w-full portrait:shrink-0 landscape:shrink-0 landscape:min-h-0 landscape:overflow-hidden"
      style={{
        ['--tablet-left-w' as string]: widthVal,
        transition: dragging ? 'none' : 'width 180ms ease, flex-basis 180ms ease',
      }}
    >
      <style>{`
        @media (orientation: landscape) {
          .tablet-left-col-shell {
            width: var(--tablet-left-w);
            flex-basis: var(--tablet-left-w);
          }
        }
      `}</style>
      <div
        dir={contentDirection}
        className="w-full flex flex-col gap-2 portrait:w-full landscape:h-full landscape:overflow-y-auto pr-0.5"
      >
        <div className="shrink-0 min-w-0">
          <DRO isTablet />
        </div>
        <div className="flex-1 flex flex-col min-w-0 min-h-[340px]">
          {jogPlugin ? (
            <div className="panel flex flex-col h-full min-h-0 overflow-hidden">
              <PluginFrame plugin={jogPlugin} onClose={onCloseJogPlugin} inline />
            </div>
          ) : (
            <TabletJogPad />
          )}
        </div>
        <CollapsibleOverrides isTablet />
      </div>
    </div>
  )
}

export function TabletMainShell({
  tabletTab,
  setTabletTab,
  onLaunchPanel,
  jogPlugin,
  onCloseJogPlugin,
  workspacePlugin,
  onCloseWorkspacePlugin,
  controlsPlugin,
  onCloseControlsPlugin,
}: TabletMainShellProps) {
  const isCompactLandscape = useIsCompactLandscape()
  const contentDirection = typeof document === 'undefined' ? 'ltr' : (document.documentElement.dir || 'ltr')
  const containerRef = useRef<HTMLDivElement>(null)

  const [leftPct, setLeftPct] = useState<number>(loadLeftPct)
  const [collapsed, setCollapsed] = useState(false)
  const [dragging, setDragging] = useState(false)

  useEffect(() => {
    const onReset = () => {
      setLeftPct(DEFAULT_LEFT_PCT)
      setCollapsed(false)
      try { localStorage.removeItem(STORAGE_KEY) } catch { /* ignore */ }
    }
    window.addEventListener('reset-layout', onReset)
    return () => window.removeEventListener('reset-layout', onReset)
  }, [])

  useEffect(() => {
    const t = setTimeout(() => {
      try { localStorage.setItem(STORAGE_KEY, String(Math.round(leftPct * 10) / 10)) } catch { /* ignore */ }
    }, 300)
    return () => clearTimeout(t)
  }, [leftPct])

  useEffect(() => {
    if (!dragging) {
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
      return
    }
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
    return () => {
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }
  }, [dragging])

  const adjustLeftPct = useCallback((deltaPx: number) => {
    const totalW = containerRef.current?.clientWidth ?? 1024
    if (totalW <= 0) return
    const deltaPct = (deltaPx / totalW) * 100
    setLeftPct(prev => Math.max(MIN_LEFT_PCT, Math.min(MAX_LEFT_PCT, prev + deltaPct)))
  }, [])

  const onDragStart = useCallback(() => {
    if (collapsed) setCollapsed(false)
    setDragging(true)
  }, [collapsed])

  const onDragEnd = useCallback(() => setDragging(false), [])

  if (isCompactLandscape) {
    return (
      <TabletCompactLandscapeLayout
        tabletTab={tabletTab}
        setTabletTab={setTabletTab}
        onLaunchPanel={onLaunchPanel}
        jogPlugin={jogPlugin}
        onCloseJogPlugin={onCloseJogPlugin}
        workspacePlugin={workspacePlugin}
        onCloseWorkspacePlugin={onCloseWorkspacePlugin}
        controlsPlugin={controlsPlugin}
        onCloseControlsPlugin={onCloseControlsPlugin}
      />
    )
  }

  const shellClass =
    'flex-1 min-h-[0px] flex portrait:flex-col landscape:flex landscape:flex-row gap-3 landscape:gap-0 p-3 overflow-y-auto landscape:overflow-hidden'

  if (workspacePlugin) {
    return (
      <div ref={containerRef} dir="ltr" className={shellClass}>
        <TabletLeftColumn
          jogPlugin={jogPlugin}
          onCloseJogPlugin={onCloseJogPlugin}
          leftPct={leftPct}
          collapsed={collapsed}
          dragging={dragging}
        />
        <div className="portrait:hidden landscape:flex items-stretch">
          <ResizeHandle
            collapseToward="left"
            collapsed={collapsed}
            onCollapseToggle={() => setCollapsed(c => !c)}
            onDelta={adjustLeftPct}
            onDragStart={onDragStart}
            onDragEnd={onDragEnd}
            dragging={dragging}
          />
        </div>
        <div dir={contentDirection} className="panel flex flex-col landscape:flex-1 landscape:min-w-0 landscape:min-h-0 portrait:min-h-[55vh] landscape:overflow-hidden">
          <PluginFrame plugin={workspacePlugin} onClose={onCloseWorkspacePlugin} inline />
        </div>
      </div>
    )
  }

  if (controlsPlugin) {
    return (
      <div ref={containerRef} dir="ltr" className={shellClass}>
        <div
          dir={contentDirection}
          className="tablet-left-col-shell panel flex flex-col portrait:shrink-0 landscape:shrink-0 landscape:min-h-0 portrait:min-h-[55vh] landscape:overflow-hidden"
          style={{
            ['--tablet-left-w' as string]: collapsed ? '0%' : `${leftPct}%`,
            transition: dragging ? 'none' : 'width 180ms ease, flex-basis 180ms ease',
          }}
        >
          <PluginFrame plugin={controlsPlugin} onClose={onCloseControlsPlugin} inline />
        </div>
        <div className="portrait:hidden landscape:flex items-stretch">
          <ResizeHandle
            collapseToward="left"
            collapsed={collapsed}
            onCollapseToggle={() => setCollapsed(c => !c)}
            onDelta={adjustLeftPct}
            onDragStart={onDragStart}
            onDragEnd={onDragEnd}
            dragging={dragging}
          />
        </div>
        <div className="flex-1 min-w-0 flex flex-col min-h-0">
          <TabletAccordion
            tabletTab={tabletTab}
            setTabletTab={setTabletTab}
            onLaunchPanel={onLaunchPanel}
          />
        </div>
      </div>
    )
  }

  return (
    <div ref={containerRef} dir="ltr" className={shellClass}>
      <TabletLeftColumn
        jogPlugin={jogPlugin}
        onCloseJogPlugin={onCloseJogPlugin}
        leftPct={leftPct}
        collapsed={collapsed}
        dragging={dragging}
      />
      <div className="portrait:hidden landscape:flex items-stretch">
        <ResizeHandle
          collapseToward="left"
          collapsed={collapsed}
          onCollapseToggle={() => setCollapsed(c => !c)}
          onDelta={adjustLeftPct}
          onDragStart={onDragStart}
          onDragEnd={onDragEnd}
          dragging={dragging}
        />
      </div>
      <div className="flex-1 min-w-0 flex flex-col min-h-0">
        <TabletAccordion tabletTab={tabletTab} setTabletTab={setTabletTab} onLaunchPanel={onLaunchPanel} />
      </div>
    </div>
  )
}