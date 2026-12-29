import { uiText as __uiText, formatUi } from '../lib/i18n'
import { useEffect, useRef, useState } from 'react'
import { ArrowRightToLine, Home, Power, Save, Square, TriangleAlert } from 'lucide-react'
import { useMachineStore } from '../store'
import { onLine, sendRaw, sendRealtime, sendSilentAlarmQuery } from '../lib/ws'
import { jogFeedKeyForAxis, loadPersistedJogFeed } from '../lib/jog'
import { clearMachineAlarm } from '../lib/alarm'
import { droFeedUnitLabel, formatAxisCoord, formatFeedRate } from '../lib/units'
import { useControllerJobStarting } from '../lib/jobState'
import { useManualAtcStore } from '../store/manualAtc'
import { useGCodeStore } from '../store/gcode'
import { useGCodeSenderStore } from '../store/gcodeSender'
import { sendAxisPosition, type AxisPositionAction, type AxisPositionMode } from '../lib/axisPosition'
import { AxisPositionDialog } from './AxisPositionDialog'
import { WearCorrection } from './WearCorrection'
import type { Units } from '../types'
import { useIsPortrait } from '../lib/viewport'

const ALARM_MESSAGES: Record<number, string> = {
  1: __uiText("components.DRO.alarm_message.1", "Hard limit triggered"),
  2: __uiText("components.DRO.alarm_message.2", "Soft limit exceeded"),
  3: __uiText("components.DRO.alarm_message.3", "Abort Cycle"),
  4: __uiText("components.DRO.alarm_message.4", "Probe fail — initial state"),
  5: __uiText("components.DRO.alarm_message.5", "Probe fail — no contact"),
  6: __uiText("components.DRO.alarm_message.6", "Homing fail — reset"),
  7: __uiText("components.DRO.alarm_message.7", "Homing fail — door open"),
  8: __uiText("components.DRO.alarm_message.8", "Homing fail — pull-off"),
  9: __uiText("components.DRO.alarm_message.9", "Homing fail — approach"),
  10: __uiText("components.DRO.alarm_message.10", "Spindle control fault"),
  11: __uiText("components.DRO.alarm_message.11", "Input Pin Initially On"),
  12: __uiText("components.DRO.alarm_message.12", "Ambiguous Switch"),
  13: __uiText("components.DRO.alarm_message.13", "Hard stop"),
  14: __uiText("components.DRO.alarm_message.14", "Machine is unhomed"),
  15: __uiText("components.DRO.alarm_message.15", "Initialization failure"),
  16: __uiText("components.DRO.alarm_message.16", "Expander reset"),
  17: __uiText("components.DRO.alarm_message.17", "G-code command error"),
  18: __uiText("components.DRO.alarm_message.18", "Probe hard limit"),
}

const AXES = ['X', 'Y', 'Z', 'A', 'B', 'C'] as const

const AXIS_COLOR: Record<string, string> = {
  X: 'var(--danger)',
  Y: 'var(--ok)',
  Z: 'var(--info)',
  A: 'var(--accent)',
  B: 'var(--purple)',
  C: 'var(--teal)',
}

type PendingAxisAction = {
  kind: 'move' | 'home'
  axis: string
}

const MOTION_STATES = new Set(['Jog', 'Hold', 'Home'])
const E_STOP_HIDE_DELAY_MS = 50
const HOME_ALL_ACTION_AXIS = 'all'
const WORK_ORIGINS = ['G54', 'G55', 'G56', 'G57', 'G58', 'G59'] as const

function useMotionControlLock(jobActive: boolean) {
  const [locked, setLocked] = useState(jobActive)

  useEffect(() => {
    if (jobActive) {
      setLocked(true)
      return
    }

    const timeoutId = window.setTimeout(() => setLocked(false), E_STOP_HIDE_DELAY_MS)
    return () => window.clearTimeout(timeoutId)
  }, [jobActive])

  return locked
}

export function DRO({
  isTablet = false,
  layout = 'default',
}: {
  isTablet?: boolean
  /** Fit beside Jog in short-height landscape without internal scroll. */
  layout?: 'default' | 'topBand'
}) {
  const status = useMachineStore(s => s.status)
  const connected = useMachineStore(s => s.connected)
  const statusReceived = useMachineStore(s => s.statusReceived)
  const controllerResetPending = useMachineStore(s => s.controllerResetPending)
  const controllerJobStarting = useControllerJobStarting()
  const setPositionMode = useMachineStore(s => s.setPositionMode)
  const axes = useMachineStore(s => s.axes)
  const [hasHoming, setHasHoming] = useState(false)
  useEffect(() => {
    if (!connected) return
    let alive = true
    fetch('/config.yaml')
      .then(r => (r.ok ? r.text() : ''))
      .then(txt => {
        if (!alive || !txt) return
        const pins = [...txt.matchAll(/limit_(?:neg|pos|all)_pin\s*:\s*([^\r\n#]+)/gi)]
          .map(m => m[1].trim().toUpperCase())
          .filter(v => v !== '' && v !== 'NO_PIN' && v !== 'VOID')
        setHasHoming(pins.length > 0)
      })
      .catch(() => {})
    return () => { alive = false }
  }, [connected])
  const units = useMachineStore(s => s.units)
  const atcBusy = useManualAtcStore(s => s.phase !== 'idle')
  const trackedJob = useGCodeStore(s => s.trackedJob !== null)
  const senderBusy = useGCodeSenderStore(s => ['streaming', 'paused', 'draining'].includes(s.phase))
  const [axisEditor, setAxisEditor] = useState<{ axis: string; mode: AxisPositionMode; value: number; units: Units } | null>(null)
  const [pendingAxisAction, setPendingAxisAction] = useState<PendingAxisAction | null>(null)
  const [pendingAxisActionStarted, setPendingAxisActionStarted] = useState(false)
  const [workOriginOpen, setWorkOriginOpen] = useState(false)
  const [visibleCols, setVisibleCols] = useState<Array<'DPos' | 'WPos' | 'MPos'>>(() => {
    try {
      const s = JSON.parse(localStorage.getItem('lathe.visibleCols') || 'null')
      if (Array.isArray(s) && s.length > 0) return s.filter((c): c is 'DPos' | 'WPos' | 'MPos' => c === 'DPos' || c === 'WPos' || c === 'MPos')
    } catch {}
    return ['DPos', 'WPos', 'MPos']
  })
  function toggleCol(col: 'DPos' | 'WPos' | 'MPos') {
    setVisibleCols(prev => {
      if (prev.includes(col) && prev.length === 1) return prev
      const order: Array<'DPos' | 'WPos' | 'MPos'> = ['DPos', 'WPos', 'MPos']
      const next = prev.includes(col) ? prev.filter(c => c !== col) : order.filter(c => prev.includes(c) || c === col)
      localStorage.setItem('lathe.visibleCols', JSON.stringify(next))
      setPositionMode(next.length === 1 && (next[0] === 'WPos' || next[0] === 'MPos') ? next[0] : 'Both')
      return next
    })
  }
  const [xDiameterMode, setXDiameterMode] = useState(() => localStorage.getItem("lathe.xDiameterMode") === "true")
  const [settleMode, setSettleMode] = useState<'ALL' | 'FEED' | 'G1_1AX' | 'OFF'>('OFF')
  const [persistTrim, setPersistTrim] = useState<boolean>(true)

  useEffect(() => {
    const off = onLine((line) => {
      const mSettle = line.match(/\bSettle\s*=\s*(ALL|FEED|G1_1AX|OFF)\b/i)
      if (mSettle) {
        setSettleMode(mSettle[1].toUpperCase() as 'ALL' | 'FEED' | 'G1_1AX' | 'OFF')
      }
      const mPersist = line.match(/\bPersist\s*=\s*([01])\b/i)
      if (mPersist) {
        setPersistTrim(mPersist[1] === '1')
      }
    })
    return off
  }, [])

  useEffect(() => {
    if (!connected) return
    const t = window.setTimeout(() => { sendRaw('$DRO/Status') }, 350)
    return () => window.clearTimeout(t)
  }, [connected])

  function changeSettleMode(next: 'ALL' | 'FEED' | 'G1_1AX' | 'OFF') {
    setSettleMode(next)
    sendRaw(`$DRO/Settle=${next}`)
  }

  function togglePersistTrim() {
    const next = !persistTrim
    setPersistTrim(next)
    sendRaw(`$DRO/Persist=${next ? 1 : 0}`)
  }
  function toggleXDiameterMode() {
    setXDiameterMode(prev => {
      const next = !prev
      localStorage.setItem("lathe.xDiameterMode", String(next))
      return next
    })
  }
  const displayCoord = (ax: string, val: number) => (ax === "X" && xDiameterMode ? val * 2 : val)
  const workOriginRef = useRef<HTMLDivElement>(null)
  const isPortrait = useIsPortrait()
  const topBandLayout = layout === 'topBand'
  const tightLayout = topBandLayout
  const tabletBtnSize = isTablet && isPortrait
    ? 'w-20 h-20'
    : topBandLayout
      ? 'w-12 h-12'
      : isTablet
        ? 'w-14 h-14'
        : 'w-8 h-8'
  const tabletIconSize = isTablet && isPortrait ? 22 : topBandLayout ? 14 : isTablet ? 16 : 11
  const tabletHomeIconSize = isTablet && isPortrait ? 30 : topBandLayout ? 18 : isTablet ? 22 : 13
  const tabletCoordBothSize = topBandLayout
    ? 'text-[1.45rem]'
    : isTablet
      ? 'text-[1.75rem]'
      : 'text-[0.95rem]'
  const tabletCoordSingleSize = topBandLayout
    ? 'text-[1.75rem]'
    : isTablet
      ? 'text-[3rem]'
      : 'text-[1.75rem]'
  const tabletAxisLabelSize = topBandLayout ? 'text-xl' : isTablet ? 'text-2xl' : 'text-base'
  const tabletActionBtnClass = isTablet && isPortrait ? 'min-h-11 text-sm' : topBandLayout ? 'min-h-9 text-xs' : isTablet ? 'min-h-10 text-sm' : 'min-h-7 text-xs'
  const tabletStopBtnClass = isTablet && isPortrait ? 'min-h-11 text-sm' : topBandLayout ? 'min-h-9 text-xs' : isTablet ? 'min-h-10 text-sm' : 'min-h-7 text-xs'
  const tabletFooterTextSize = topBandLayout
    ? 'text-sm'
    : isTablet
      ? 'text-xl'
      : 'text-base'
  const activeWorkOrigin = WORK_ORIGINS.includes(status.gcodeModes?.wcs as (typeof WORK_ORIGINS)[number])
    ? status.gcodeModes?.wcs as (typeof WORK_ORIGINS)[number]
    : null

  const wCoords: Record<string, number> = {
    X: status.wpos.x, Y: status.wpos.y, Z: status.wpos.z,
    A: status.wpos.a ?? 0, B: status.wpos.b ?? 0, C: status.wpos.c ?? 0,
  }
  const mCoords: Record<string, number> = {
    X: status.mpos.x, Y: status.mpos.y, Z: status.mpos.z,
    A: status.mpos.a ?? 0, B: status.mpos.b ?? 0, C: status.mpos.c ?? 0,
  }
  const droRaw = (status as any).dro
  const dCoords: Record<string, number> = {
    X: droRaw?.x ?? status.wpos.x, Y: status.wpos.y, Z: droRaw?.z ?? status.wpos.z,
    A: status.wpos.a ?? 0, B: status.wpos.b ?? 0, C: status.wpos.c ?? 0,
  }
  const visibleAxes = AXES.slice(0, axes).filter(ax => ax !== 'Y')
  const isJobActive = useMotionControlLock(
    ((status.state === 'Run' && (trackedJob || senderBusy || !!status.sdFilename)) || status.state === 'Hold' || controllerJobStarting || controllerResetPending),
  )
  const isHomeAllPending = pendingAxisAction?.axis === HOME_ALL_ACTION_AXIS
  const shouldHideMotionControls = isJobActive && pendingAxisAction === null
  const areAxisButtonsDisabled = pendingAxisAction !== null
  const axisEntryDisabled = !connected || !statusReceived || (status.state !== 'Idle' || isJobActive || !!status.sdFilename || trackedJob || senderBusy) || controllerResetPending || areAxisButtonsDisabled || atcBusy

  // Auto-query alarm details when entering alarm state without a name
  useEffect(() => {
    if (status.state === 'Alarm' && !status.alarmName) {
      sendSilentAlarmQuery()
    }
  }, [status.state, status.alarmName])

  useEffect(() => {
    if (!pendingAxisAction) return

    if (!pendingAxisActionStarted) {
      if (MOTION_STATES.has(status.state)) {
        setPendingAxisActionStarted(true)
      }
      return
    }

    if (!MOTION_STATES.has(status.state)) {
      setPendingAxisAction(null)
      setPendingAxisActionStarted(false)
    }
  }, [pendingAxisAction, pendingAxisActionStarted, status.state])

  useEffect(() => {
    if (!pendingAxisAction || pendingAxisActionStarted) return

    const timeoutId = window.setTimeout(() => {
      setPendingAxisAction(current => current === pendingAxisAction ? null : current)
    }, 1500)

    return () => window.clearTimeout(timeoutId)
  }, [pendingAxisAction, pendingAxisActionStarted])

  useEffect(() => {
    if (!workOriginOpen) return

    function handleOutsideClick(event: MouseEvent) {
      if (workOriginRef.current && !workOriginRef.current.contains(event.target as Node)) {
        setWorkOriginOpen(false)
      }
    }

    document.addEventListener('mousedown', handleOutsideClick)
    return () => document.removeEventListener('mousedown', handleOutsideClick)
  }, [workOriginOpen])
  function zeroAxis(axis: string) { sendRaw('G10 L20 P0 ' + axis + '0'); sendRaw('$DRO/Zero=' + axis + '=0') }
  function zeroAll() { sendRaw('G10 L20 P0 X0 Z0'); sendRaw('$DRO/Zero=ALL') }
  function goToZeroAll() {
    const [kx, dx] = jogFeedKeyForAxis('X'); const fx = loadPersistedJogFeed(kx, dx)
    const [kz, dz] = jogFeedKeyForAxis('Z'); const fz = loadPersistedJogFeed(kz, dz)
    setPendingAxisAction({ kind: 'move', axis: HOME_ALL_ACTION_AXIS })
    setPendingAxisActionStarted(false)
    sendRaw(`G90 G21 G1 X0 Z0 F${Math.min(fx, fz)}`)
  }
  function goToZero(axis: string) {
    const [feedKey, fallbackFeed] = jogFeedKeyForAxis(axis)
    const feed = loadPersistedJogFeed(feedKey, fallbackFeed)
    setPendingAxisAction({ kind: 'move', axis })
    setPendingAxisActionStarted(false)
    sendRaw(`G90 G21 G1 ${axis}0 F${feed}`)
  }
  function homeAxis(axis: string) {
    setPendingAxisAction({ kind: 'home', axis })
    setPendingAxisActionStarted(false)
    sendRaw(`$H${axis}`)
  }
  function homeAll() {
    setPendingAxisAction({ kind: 'home', axis: HOME_ALL_ACTION_AXIS })
    setPendingAxisActionStarted(false)
    sendRaw('$H')
  }
  function cancelPendingAxisAction() {
    if (pendingAxisAction?.kind === 'move') {
      sendRealtime(0x85)
      return
    }
    sendRealtime(0x18)
  }

  const [wearOpen, setWearOpen] = useState(false)
  useEffect(() => { if (status.state !== 'Hold') setWearOpen(false) }, [status.state])

  function openAxisEditor(axis: string, mode: AxisPositionMode, value: number) {
    if (!axisEntryDisabled) setAxisEditor({ axis, mode, value: displayCoord(axis, value), units })
  }

  function applyAxisPosition(action: AxisPositionAction, input: string) {
    if (!axisEditor || axisEntryDisabled) return false
    const { axis, mode, units: entryUnits } = axisEditor
    let effectiveInput = input
    if (axis === "X" && xDiameterMode) {
      const parsed = Number.parseFloat(input.replace(",", "."))
      if (Number.isFinite(parsed)) effectiveInput = String(parsed / 2)
    }
    if (!sendAxisPosition(action, axis, mode, effectiveInput, entryUnits)) return false
    if (action === 'set' && (axis === 'X' || axis === 'Z')) {
      const parsedVal = Number.parseFloat(effectiveInput.replace(',', '.'))
      if (Number.isFinite(parsedVal)) {
        const valMm = entryUnits === 'in' ? parsedVal * 25.4 : parsedVal
        sendRaw('$DRO/Zero=' + axis + '=' + valMm.toFixed(4))
      }
    }
    if (action === 'go') {
      setPendingAxisAction({ kind: 'move', axis })
      setPendingAxisActionStarted(false)
    }
    return true
  }

  return (
    <div className={`panel flex flex-col ${topBandLayout ? 'h-full' : ''}`}>
      <div dir="ltr" className={`panel-header justify-between shrink-0 ${tightLayout ? 'flex-wrap gap-y-1 py-1.5' : ''}`}>
        <span className={`font-bold ${tightLayout ? 'text-base' : 'text-lg'}`}>{__uiText("components.DRO.position.1", "Position")}</span>
        <GCodeModesRow />
      </div>

      {/* Feed / Spindle readout */}
      <div dir="ltr" className={`border-b border-border px-3 flex justify-between font-mono text-text-muted shrink-0 ${
        topBandLayout ? 'py-0.5' : isTablet ? 'py-2' : 'py-1'
      } ${tabletFooterTextSize}`}>
        <div className="flex items-center gap-1.5">
          <span>F</span>
          <span className="text-text-primary">{formatFeedRate(status.feed, units)}</span>
          <span className={`text-text-dim ${isTablet ? 'text-base' : 'text-sm'}`}>{droFeedUnitLabel(units)}</span>
        </div>
        <button
          type="button"
          onClick={toggleXDiameterMode}
          title={xDiameterMode ? __uiText("components.DRO.diameter_mode_tip.1", "Diameter mode (X × 2). Tap to switch to radius") : __uiText("components.DRO.radius_mode_tip.1", "Radius mode (X × 1). Tap to switch to diameter")}
          className={`px-2 py-0.5 rounded-sm border font-bold transition-colors ${
            xDiameterMode
              ? "bg-accent/20 border-accent text-accent"
              : "bg-elevated border-border text-text-muted hover:text-text-primary"
          }`}
        >
          {xDiameterMode ? "X: Ø" : "X: R"}
        </button>
        <div className="flex items-center gap-1.5">
          <span>S</span>
          <span className="text-text-primary">{status.spindle}</span>
          <span className={`text-text-dim ${isTablet ? 'text-base' : 'text-sm'}`}>rpm</span>
        </div>
      </div>

      {/* Action buttons */}
      <div dir="ltr" className={`px-3 flex gap-2 shrink-0 ${topBandLayout ? 'py-1' : 'py-2'}`}>
        {hasHoming && !shouldHideMotionControls && !isHomeAllPending && (
          <button
            className={`btn btn-ghost min-w-0 flex-1 whitespace-nowrap py-1 leading-tight font-bold flex items-center justify-center gap-1.5 ${tabletActionBtnClass}`}
            onClick={homeAll}
            title={__uiText("components.DRO.home_all_axes.1", "Home all axes")}
            disabled={areAxisButtonsDisabled}
          >
            <Home size={isTablet && isPortrait ? 16 : topBandLayout ? 14 : isTablet ? 15 : 12} />
            {__uiText("components.DRO.home_all.1", "Home All")}
          </button>
        )}
        {!shouldHideMotionControls && !isHomeAllPending && (
          <button
            className={`btn btn-ghost min-w-0 flex-1 whitespace-nowrap py-1 leading-tight font-bold flex items-center justify-center gap-1.5 ${tabletActionBtnClass}`}
            onClick={goToZeroAll}
            title="Return all axes to work zero (X0 Z0)"
            disabled={areAxisButtonsDisabled}
          >
            <ArrowRightToLine size={isTablet && isPortrait ? 16 : topBandLayout ? 14 : isTablet ? 15 : 12} />
            {__uiText("components.DRO.go_zero_all.1", "0 All")}
          </button>
        )}
        {!shouldHideMotionControls && !isHomeAllPending && (
          <button
            className={`btn btn-accent-soft min-w-0 flex-1 whitespace-nowrap py-1 leading-tight font-bold ${tabletActionBtnClass}`}
            onClick={zeroAll}
            title={__uiText("components.DRO.set_current_position_as_work_zero_f.1", "Set current position as work zero for all axes")}
            disabled={areAxisButtonsDisabled}
          >
            {__uiText("components.DRO.zero_all.1", "⊙ Zero All")}
          </button>
        )}
        {!shouldHideMotionControls && isHomeAllPending && (
          <button
            className={`btn btn-warn min-w-0 flex-1 whitespace-nowrap py-1 leading-tight font-bold flex items-center justify-center gap-1.5 ${tabletStopBtnClass}`}
            onClick={cancelPendingAxisAction}
            title={__uiText("components.DRO.abort_homing_soft_reset_controller.1", "Abort homing (soft reset controller)")}
          >
            <Square size={isTablet && isPortrait ? 16 : topBandLayout ? 14 : isTablet ? 15 : 12} className="fill-current" />
            {__uiText("components.DRO.abort_homing.1", "Abort Homing")}
          </button>
        )}
        {shouldHideMotionControls && (
          <button
            className="btn min-w-0 flex-1 min-h-10 whitespace-normal py-1 text-2xl leading-tight font-bold flex items-center justify-center gap-1.5 bg-danger hover:bg-danger/85 text-white border-transparent"
            onClick={() => sendRealtime(0x18)}
            title={__uiText("components.DRO.e_stop_soft_reset_the_controller.1", "E-Stop — soft reset the controller")}
          >
            <Power className='w-6 h-6 shrink-0' />
            {__uiText("components.DRO.e_stop.1", "E-Stop")}
          </button>
        )}
      </div>

      {/* Axis rows – compact */}
      <div dir="ltr" className={`border-t border-border px-3 shrink-0 ${topBandLayout ? 'space-y-0 py-0.5' : 'space-y-0.5 py-2'}`}>
        <div className="flex items-center gap-2 pb-1">
          <div ref={workOriginRef} className="relative">
            <button
              onClick={() => setWorkOriginOpen(open => !open)}
              className={`flex h-full w-full items-center justify-center gap-1 whitespace-nowrap ${tightLayout ? 'px-1.5 py-0.5 text-sm' : 'px-2.5 py-0.5 text-base'} rounded-sm border transition-colors ${
                workOriginOpen
                  ? 'bg-accent/10 border-accent/50 text-accent'
                  : 'bg-elevated border-border text-text-primary hover:border-border-strong'
              }`}
              title={__uiText("components.DRO.select_work_origin.1", "Select work origin")}
            >
              <span className="font-mono">{activeWorkOrigin ?? 'WCS'}</span>
              <svg
                className={`w-3 h-3 transition-transform ${workOriginOpen ? 'rotate-180' : ''}`}
                viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"
              >
                <path d="M2 4l4 4 4-4" />
              </svg>
            </button>
            {workOriginOpen && (
              <div className="absolute left-0 top-full mt-1 min-w-[5.5rem] overflow-hidden rounded-sm border border-border bg-surface shadow-lg z-20 py-1">
                {WORK_ORIGINS.map(origin => {
                  const isActive = origin === activeWorkOrigin
                  return (
                    <button
                      key={origin}
                      onClick={() => {
                        sendRaw(origin)
                        setWorkOriginOpen(false)
                      }}
                      className={`w-full px-3 py-1.5 text-left text-base font-mono transition-colors ${
                        isActive
                          ? 'bg-accent/10 text-accent font-semibold'
                          : 'text-text-primary hover:bg-elevated'
                      }`}
                    >
                      {origin}
                    </button>
                  )
                })}
              </div>
            )}
          </div>
          <div className={`flex-1 grid ${visibleCols.length === 1 ? 'grid-cols-1' : visibleCols.length === 2 ? 'grid-cols-2' : 'grid-cols-3'} gap-1.5 text-sm font-mono text-text-muted uppercase tracking-widest`}>
            {visibleCols.length > 1 && visibleCols.includes('DPos') && <span className="text-right text-accent">D</span>}
            {visibleCols.length > 1 && visibleCols.includes('WPos') && <span className="text-right">W</span>}
            {visibleCols.length > 1 && visibleCols.includes('MPos') && <span className="text-right">M</span>}
          </div>
          <div className="segmented-control min-w-0 normal-case tracking-normal shrink-0">{(['DPos', 'WPos', 'MPos'] as const).map(m => (<button key={m} type="button" aria-pressed={visibleCols.includes(m)} onClick={() => toggleCol(m)} className={`min-w-0 px-2 whitespace-nowrap ${isTablet && !tightLayout ? 'min-h-8' : ''}`}>{m}</button>))}</div>
        </div>
        {visibleAxes.map(ax => {
          const singleCol = visibleCols.length === 1 ? visibleCols[0] : null
          const colSize = singleCol ? tabletCoordSingleSize : tabletCoordBothSize
          return (
          <div key={ax} className={`flex items-center ${topBandLayout ? 'gap-1' : 'gap-2'}`}>
            <span className={`font-black uppercase tracking-widest w-4 shrink-0 select-none ${tabletAxisLabelSize}`} style={{ color: AXIS_COLOR[ax] ?? 'var(--text-muted)' }}>{ax === "X" && xDiameterMode ? "XØ" : ax}</span>           <div className={`flex-1 grid ${visibleCols.length === 1 ? 'grid-cols-1' : visibleCols.length === 2 ? 'grid-cols-2' : 'grid-cols-3'} gap-1.5 min-w-0`}>
              {visibleCols.includes('DPos') && <button disabled={axisEntryDisabled && !(ax === 'X' && status.state === 'Hold')} onClick={() => ax === 'X' && status.state === 'Hold' ? setWearOpen(true) : openAxisEditor(ax, 'WPos', wCoords[ax])} title={formatUi(__uiText("components.DRO.dynamic.4", "Edit {v0} {v1} position"), { v0: ax, v1: __uiText("components.DRO.work_position_kind.1", "work") + "/" + __uiText("components.DRO.machine_position_kind.1", "machine") })} aria-label={formatUi(__uiText("components.DRO.dynamic.5", "Set or go to {v0} work position"), { v0: ax }) + formatUi(__uiText("components.DRO.dynamic.11", "Go to {v0} machine position"), { v0: ax })} className={`text-right font-mono tabular-nums tracking-tight min-w-0 overflow-hidden rounded-sm hover:bg-elevated disabled:hover:bg-transparent ${colSize}`} style={{ fontWeight: singleCol ? 300 : 400, lineHeight: 1.2, color: 'var(--accent)' }}>{formatAxisCoord(displayCoord(ax, dCoords[ax]), ax, units)}</button>}
              {visibleCols.includes('WPos') && <button disabled={axisEntryDisabled && !(ax === 'X' && status.state === 'Hold')} onClick={() => ax === 'X' && status.state === 'Hold' ? setWearOpen(true) : openAxisEditor(ax, 'WPos', wCoords[ax])} aria-label={formatUi(__uiText("components.DRO.dynamic.1", "Edit {v0} work position"), { v0: ax })} title={formatUi(__uiText("components.DRO.dynamic.2", "Set or go to {v0} work position"), { v0: ax })} className={`text-right font-mono tabular-nums tracking-tight min-w-0 overflow-hidden rounded-sm hover:bg-elevated disabled:hover:bg-transparent ${colSize}`} style={{ fontWeight: 300, lineHeight: 1.2, color: 'var(--text-primary)' }}>{formatAxisCoord(displayCoord(ax, wCoords[ax]), ax, units)}</button>}
              {visibleCols.includes('MPos') && <button disabled={axisEntryDisabled} onClick={() => openAxisEditor(ax, 'MPos', mCoords[ax])} aria-label={formatUi(__uiText("components.DRO.dynamic.3", "Edit {v0} machine position"), { v0: ax })} title={formatUi(__uiText("components.DRO.dynamic.10", "Go to {v0} machine position"), { v0: ax })} className={`text-right font-mono tabular-nums tracking-tight min-w-0 overflow-hidden rounded-sm hover:bg-elevated disabled:hover:bg-transparent ${colSize}`} style={{ fontWeight: 300, lineHeight: 1.2, color: singleCol ? 'var(--text-primary)' : 'var(--text-muted)' }}>{formatAxisCoord(displayCoord(ax, mCoords[ax]), ax, units)}</button>}
            </div>
            {!shouldHideMotionControls && (
              pendingAxisAction?.axis === ax && pendingAxisAction.kind === 'move' ? (
                <button
                  className={`shrink-0 flex items-center justify-center rounded-sm
                             border border-danger/50 text-danger bg-danger/10
                             hover:bg-danger/15 transition-all duration-100 ${tabletBtnSize}`}
                  onClick={cancelPendingAxisAction}
                  title={formatUi(__uiText("components.DRO.dynamic.7", "Cancel {v0} move"), { v0: ax })}
                >
                  <Square size={tabletIconSize} className="fill-current" />
                </button>
              ) : (
                <button
                  className={`shrink-0 flex items-center justify-center gap-0.5 rounded-sm
                             border border-border text-text-muted
                             hover:text-accent hover:border-accent/50 hover:bg-accent/5
                             disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:text-text-muted disabled:hover:border-border disabled:hover:bg-transparent
                             transition-all duration-100 ${tabletBtnSize}`}
                  onClick={() => goToZero(ax)}
                  title={formatUi(__uiText("components.DRO.dynamic.12", "Go to {v0} zero"), { v0: ax })}
                  disabled={areAxisButtonsDisabled}
                >
                  <ArrowRightToLine size={tabletIconSize} />
                  <span className={`font-mono ${isTablet ? 'text-lg' : 'text-[11px]'}`}>0</span>
                </button>
              )
            )}
{hasHoming && !shouldHideMotionControls && (
              pendingAxisAction?.axis === ax && pendingAxisAction.kind === 'home' ? (
                <button
                  className={`shrink-0 flex items-center justify-center rounded-sm
                             border border-danger/50 text-danger bg-danger/10
                             hover:bg-danger/15 transition-all duration-100 ${tabletBtnSize}`}
                  onClick={cancelPendingAxisAction}
                  title={formatUi(__uiText("components.DRO.dynamic.8", "Abort {v0} homing"), { v0: ax })}
                >
                  <Square size={tabletIconSize} className="fill-current" />
                </button>
              ) : (
                <button
                  className={`shrink-0 flex items-center justify-center rounded-sm
                             border border-border text-text-muted
                             disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:border-border disabled:hover:bg-transparent
                             hover:border-current hover:bg-current/5
                             transition-all duration-100 ${tabletBtnSize}`}
                  style={{ ['--tw-text-opacity' as string]: '1' } as React.CSSProperties}
                  onClick={() => homeAxis(ax)}
                  title={formatUi(__uiText("components.DRO.dynamic.9", "Home {v0}"), { v0: ax })}
                  disabled={areAxisButtonsDisabled}
                >
                  <Home size={tabletHomeIconSize} style={{ color: AXIS_COLOR[ax] ?? 'var(--text-muted)' }} />
                </button>
              )
            )}
{!shouldHideMotionControls && (
              <button
                className={`shrink-0 flex items-center justify-center rounded-sm
                           border border-border text-text-muted font-bold
                           hover:text-accent hover:border-accent/50 hover:bg-accent/5
                           disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:text-text-muted disabled:hover:border-border disabled:hover:bg-transparent
                           transition-all duration-100 ${tabletBtnSize} ${isTablet ? 'text-xl' : 'text-base'}`}
                onClick={() => zeroAxis(ax)}
                title={formatUi(__uiText("components.DRO.dynamic.6", "Zero {v0}"), { v0: ax })}
                disabled={areAxisButtonsDisabled}
              >
                Z
              </button>
            )}
                                  </div>
          )
        })}
      </div>

      <div dir="ltr" className={`border-t border-border px-3 flex items-center justify-between gap-1.5 shrink-0 ${topBandLayout ? 'py-1' : 'py-1.5'}`}>
        <span className="text-[11px] font-semibold text-text-muted uppercase tracking-wide shrink-0">
          {__uiText("components.DRO.settle_label.1", "Settle")}
        </span>
        <div className="segmented-control min-w-0 flex-1">
          {([
            ['ALL', __uiText("components.DRO.settle_all.1", "All")],
            ['FEED', __uiText("components.DRO.settle_feed.1", "G1")],
            ['G1_1AX', __uiText("components.DRO.settle_g1_1ax.1", "G1 1-ax")],
            ['OFF', __uiText("components.DRO.settle_off.1", "Off")],
          ] as const).map(([modeKey, label]) => (
            <button
              key={modeKey}
              type="button"
              disabled={!connected}
              aria-pressed={settleMode === modeKey}
              onClick={() => changeSettleMode(modeKey)}
              className="min-w-0 flex-1 px-1.5 py-0.5 text-xs whitespace-nowrap"
            >
              {label}
            </button>
          ))}
        </div>
        <button
          type="button"
          disabled={!connected}
          onClick={togglePersistTrim}
          title={__uiText("components.DRO.settle_persist_tip.1", "Save settle mode and learned backlash to controller NVS")}
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-sm border text-xs font-semibold shrink-0 transition-colors ${
            persistTrim
              ? 'bg-accent/20 border-accent text-accent'
              : 'bg-elevated border-border text-text-muted hover:text-text-primary'
          }`}
        >
          <Save size={12} />
          <span>{__uiText("components.DRO.settle_save.1", "Save")}</span>
        </button>
      </div>

      {status.state === 'Alarm' && (
        <div className={`flex flex-col border-t border-danger bg-danger/10 px-3 shrink-0 ${
          topBandLayout ? 'py-1.5 gap-1.5' : 'py-2 gap-2'
        }`}>
          <div className={`flex items-start ${topBandLayout ? 'gap-2' : 'gap-2.5'}`}>
            <TriangleAlert
              className="text-danger shrink-0"
              size={topBandLayout ? 16 : isTablet ? 20 : 18}
            />
            <div className="flex flex-col gap-0.5 flex-1 min-w-0">
              <span className={`font-bold text-danger uppercase tracking-wide leading-none ${
                topBandLayout ? 'text-xs' : isTablet ? 'text-sm' : 'text-sm'
              }`}>
                {__uiText("components.DRO.alarm.1", "Alarm")}
              </span>
              <span className={`text-text-primary leading-snug ${
                topBandLayout ? 'text-xs' : isTablet ? 'text-sm' : 'text-sm'
              }`}>
                {(status.alarmCode != null ? ALARM_MESSAGES[status.alarmCode] : undefined)
                  ?? status.alarmName
                  ?? (status.alarmCode != null
                    ? formatUi(__uiText("components.DRO.unknown_alarm.1", "Unknown alarm code {code}"), { code: status.alarmCode })
                    : __uiText("components.DRO.extra_coverage.1", "Machine is in alarm state"))}
              </span>
            </div>
          </div>
          <button
            className={`btn btn-danger w-full font-bold ${
              topBandLayout ? 'h-7 text-xs' : isTablet ? 'h-8 text-sm' : 'h-7 text-sm'
            }`}
            onClick={() => clearMachineAlarm(status.alarmCode)}
          >
            {__uiText("components.DRO.clear_alarm.1", "Clear Alarm")}
          </button>
        </div>
      )}

      {wearOpen && status.state === 'Hold' && <WearCorrection isTablet={isTablet} onClose={() => setWearOpen(false)} />}
      {axisEditor && <AxisPositionDialog {...axisEditor} isTablet={isTablet} disabled={axisEntryDisabled} onAction={applyAxisPosition} onClose={() => setAxisEditor(null)} />}
    </div>
  )
}

const MODE_TOOLTIPS: Record<string, string> = {
  G0: __uiText("components.DRO.mode_tooltip.1", "Rapid move"), G1: __uiText("components.DRO.mode_tooltip.2", "Linear feed move"), G2: __uiText("components.DRO.mode_tooltip.3", "Arc CW"), G3: __uiText("components.DRO.mode_tooltip.4", "Arc CCW"),
  'G38.2': __uiText("components.DRO.mode_tooltip.5", "Probe toward, error on fail"), 'G38.3': __uiText("components.DRO.mode_tooltip.6", "Probe toward"),
  'G38.4': __uiText("components.DRO.mode_tooltip.7", "Probe away, error on fail"), 'G38.5': __uiText("components.DRO.mode_tooltip.8", "Probe away"), G80: __uiText("components.DRO.mode_tooltip.9", "Motion cancel"),
  G54: __uiText("components.DRO.mode_tooltip.10", "Work coord 1"), G55: __uiText("components.DRO.mode_tooltip.11", "Work coord 2"), G56: __uiText("components.DRO.mode_tooltip.12", "Work coord 3"),
  G57: __uiText("components.DRO.mode_tooltip.13", "Work coord 4"), G58: __uiText("components.DRO.mode_tooltip.14", "Work coord 5"), G59: __uiText("components.DRO.mode_tooltip.15", "Work coord 6"),
  'G59.1': __uiText("components.DRO.mode_tooltip.16", "Work coord 7"), 'G59.2': __uiText("components.DRO.mode_tooltip.17", "Work coord 8"), 'G59.3': __uiText("components.DRO.mode_tooltip.18", "Work coord 9"),
  G17: __uiText("components.DRO.mode_tooltip.19", "XY plane"), G18: __uiText("components.DRO.mode_tooltip.20", "XZ plane"), G19: __uiText("components.DRO.mode_tooltip.21", "YZ plane"),
  G20: __uiText("components.DRO.mode_tooltip.22", "Inches"), G21: __uiText("components.DRO.mode_tooltip.23", "Millimeters"),
  G90: __uiText("components.DRO.mode_tooltip.24", "Absolute distance"), G91: __uiText("components.DRO.mode_tooltip.25", "Incremental distance"),
  'G90.1': __uiText("components.DRO.mode_tooltip.26", "Absolute arc IJK"), 'G91.1': __uiText("components.DRO.mode_tooltip.27", "Incremental arc IJK"),
  G93: __uiText("components.DRO.mode_tooltip.28", "Inverse time feed"), G94: __uiText("components.DRO.mode_tooltip.29", "Units per minute"), G95: __uiText("components.DRO.mode_tooltip.30", "Units per revolution"),
  G40: __uiText("components.DRO.mode_tooltip.31", "Cutter comp off"), G41: __uiText("components.DRO.mode_tooltip.32", "Cutter comp left"), G42: __uiText("components.DRO.mode_tooltip.33", "Cutter comp right"),
  'G43.1': __uiText("components.DRO.mode_tooltip.34", "Tool length applied"), G49: __uiText("components.DRO.mode_tooltip.35", "Tool length cancel"),
  M0: __uiText("components.DRO.mode_tooltip.36", "Program pause"), M1: __uiText("components.DRO.mode_tooltip.37", "Optional pause"), M2: __uiText("components.DRO.mode_tooltip.38", "Program end"), M30: __uiText("components.DRO.mode_tooltip.39", "Program end + rewind"),
  M3: __uiText("components.DRO.mode_tooltip.40", "Spindle CW"), M4: __uiText("components.DRO.mode_tooltip.41", "Spindle CCW"), M5: __uiText("components.DRO.mode_tooltip.42", "Spindle off"),
  M7: __uiText("components.DRO.mode_tooltip.43", "Mist coolant"), M8: __uiText("components.DRO.mode_tooltip.44", "Flood coolant"), M9: __uiText("components.DRO.mode_tooltip.45", "Coolant off"),
}

function GCodeModesRow() {
  const modes = useMachineStore(s => s.status.gcodeModes)
  if (!modes) return null

  const order: Array<keyof typeof modes> = [
    'motion', 'wcs', 'units', 'distance', 'feedRateMode', 'plane',
    'arcDistance', 'cutterComp', 'toolLength', 'spindle', 'programState',
  ]
  const items = order
    .map(k => modes[k])
    .filter((v): v is string => typeof v === 'string' && v.length > 0)

  if (items.length === 0) return null

  const textSize = 'text-[10px]'

  return (
    <div className={`grid grid-rows-2 grid-flow-col gap-0.5 font-mono select-none cursor-default ${textSize}`}>
      {items.map(word => (
        <span
          key={word}
          title={MODE_TOOLTIPS[word] ?? word}
          className="px-1 py-0 leading-tight rounded-sm bg-elevated border border-border text-text-primary whitespace-nowrap"
        >
          {word}
        </span>
      ))}
      {modes.tool != null && (
        <span
          title={__uiText("components.DRO.active_tool.1", "Active tool")}
          className="px-1 py-0 leading-tight rounded-sm bg-elevated border border-border text-text-muted whitespace-nowrap"
        >
          T{modes.tool}
        </span>
      )}
    </div>
  )
}
