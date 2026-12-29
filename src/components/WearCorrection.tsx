import { uiText as __uiText } from '../lib/i18n'
import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { useMachineStore } from '../store'
import { useJobResume } from '../lib/jobResume'
import { sendCommand } from '../lib/http'

/** Size correction at an M0 pause: shifts the work offset in X, nothing moves. */
export function WearCorrection({ isTablet = false, onClose }: { isTablet?: boolean; onClose: () => void }) {
  const screenX = useMachineStore(s => (s.status as { dro?: { x?: number } }).dro?.x ?? s.status.wpos.x)
  const diameter = localStorage.getItem('lathe.xDiameterMode') === 'true'
  // Mounted when X is tapped, so the required size starts as the value on screen
  const [target, setTarget] = useState(() => (diameter ? screenX * 2 : screenX).toFixed(3))
  const [actual, setActual] = useState('')
  const [error, setError] = useState(false)
  const [busy, setBusy] = useState(false)
  const [applied, setApplied] = useState<string | null>(null)
  const job = useJobResume()

  const num = (v: string) => (v.trim() === '' ? NaN : Number(v.replace(',', '.')))
  // FluidNC works in radius: a diameter difference is halved
  const delta = (num(target) - num(actual)) / (diameter ? 2 : 1)
  const valid = Number.isFinite(delta) && Math.abs(delta) <= 0.5 && delta !== 0

  async function apply() {
    setBusy(true)
    setError(false)
    setApplied(null)
    try {
      const reply = await sendCommand('$DRO/Wear=X' + delta.toFixed(3), 5000)
      if (!/DRO wear X=/.test(String(reply))) throw new Error('rejected')
      setApplied(delta.toFixed(3))
      setActual('')
      setBusy(false)
    } catch {
      setError(true)
      setBusy(false)
    }
  }

  // Own keypad instead of inputs, so the Android keyboard never appears
  const [field, setField] = useState<'target' | 'actual'>('actual')
  const fresh = useRef(true) // the first key replaces the whole value
  const dialogRef = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = dialogRef.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])

  function press(key: string) {
    const draft = field === 'target' ? target : actual
    let next: string
    if (key === '±') next = draft.startsWith('-') ? draft.slice(1) : '-' + draft
    else if (key === '⌫') next = draft.slice(0, -1)
    else next = (fresh.current ? '' : draft) + key
    if (!/^-?\d*\.?\d*$/.test(next) || next.length > 12) return
    fresh.current = false
    if (field === 'target') setTarget(next)
    else setActual(next)
    setApplied(null)
    setError(false)
  }

  function row(id: 'target' | 'actual', label: string, value: string) {
    return (
      <div className={`flex items-center rounded border bg-elevated ${field === id ? 'border-accent' : 'border-border'}`}>
        <button type="button" className="min-w-0 flex-1 px-3 py-1 text-left" onClick={() => { setField(id); fresh.current = true }}>
          <span className="block text-xs text-text-muted">{label}</span>
          <span className={`block font-mono tabular-nums ${isTablet ? 'text-3xl h-10' : 'text-2xl h-8'}`}>{value}</span>
        </button>
        {field === id && <button type="button" className="btn btn-ghost h-14 w-14 shrink-0 p-0 text-2xl" onClick={() => press('⌫')}>⌫</button>}
      </div>
    )
  }

  const action = `flex-1 ${isTablet ? 'h-16 text-xl' : 'h-11'}`
  return (
    <dialog ref={dialogRef} onCancel={event => { event.preventDefault(); onClose() }}
      onKeyDown={event => {
        event.stopPropagation()
        const key = event.key === 'Backspace' ? '⌫' : event.key === ',' ? '.' : event.key
        if (/^[\d.⌫-]$/.test(key)) press(key === '-' ? '±' : key)
      }}
      className={`w-[calc(100%-2rem)] m-auto ${isTablet ? 'max-w-xl' : 'max-w-xs'} max-h-[calc(100svh-1rem)] overflow-y-auto rounded-xl border border-border bg-surface p-4 text-text-primary shadow-2xl backdrop:bg-black/60`}>
      <div className="flex items-center justify-between gap-2 mb-3">
        <h2 className={`font-semibold ${isTablet ? 'text-xl' : 'text-base'}`}>{diameter
          ? __uiText("components.WearCorrection.title_diameter.1", "X correction, diameters (mm)")
          : __uiText("components.WearCorrection.title_radius.1", "X correction, radius values (mm)")}</h2>
        <button type="button" className={`btn btn-ghost shrink-0 p-0 ${isTablet ? 'h-14 w-14' : 'h-10 w-10'}`} onClick={onClose}
          aria-label={__uiText("components.WearCorrection.close.1", "Close")}><X size={isTablet ? 24 : 18} /></button>
      </div>
      <div className={isTablet ? 'grid grid-cols-2 gap-3' : 'flex flex-col gap-3'}>
        <div className="min-w-0 flex flex-col gap-2">
          {row('target', __uiText("components.WearCorrection.target.1", "Required size"), target)}
          {row('actual', __uiText("components.WearCorrection.actual.1", "Measured size"), actual)}
          <div className="text-sm font-mono">
            {__uiText("components.WearCorrection.shift.1", "Tool shift (radius):")} {Number.isFinite(delta) ? delta.toFixed(3) : '—'}
          </div>
          {applied !== null && <div className="text-sm font-mono text-accent">{__uiText("components.WearCorrection.applied.1", "Applied, shift:")} {applied}</div>}
          {error && <div role="alert" className="text-sm text-danger">{__uiText("components.WearCorrection.error.1", "The controller did not accept the command")}</div>}
          <p className="flex-1 text-xs leading-relaxed text-text-muted">{__uiText("components.WearCorrection.hint.1", "Required size is filled from the screen; change it if X has moved. Nothing moves now. Run the finishing pass again. Limit per apply: 0.5 mm on radius (1.0 mm on diameter).")}</p>
          <div className="text-sm font-bold">{__uiText("components.WearCorrection.spindle.1", "Turn the spindle on before resuming.")}</div>
          <div className="flex gap-2">
            <button type="button" className={`btn btn-ghost ${action}`} disabled={busy || !valid} onClick={() => void apply()}>
              {__uiText("components.WearCorrection.apply.1", "Apply")}
            </button>
            <button type="button" className={`btn btn-ok-solid ${action}`} disabled={job.disabled || busy || actual !== ''} onClick={() => { if (job.resume()) onClose() }}>
              {__uiText("components.WearCorrection.resume.1", "Resume G-code")}
            </button>
          </div>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {['7', '8', '9', '4', '5', '6', '1', '2', '3', '±', '0', '.'].map(key => (
            <button type="button" key={key} className={`btn btn-ghost bg-elevated text-2xl [@media(max-height:420px)]:h-11 ${isTablet ? 'h-16' : 'h-12'}`} onClick={() => press(key)}>{key}</button>
          ))}
        </div>
      </div>
    </dialog>
  )
}
