import { uiText as __uiText } from '../lib/i18n'
import { useState } from 'react'
import { useMachineStore } from '../store'
import { useJobResume } from '../lib/jobResume'
import { sendCommand } from '../lib/http'

/** Size correction at an M0 pause: shifts the work offset in X, nothing moves. */
export function WearCorrection({ onClose }: { onClose: () => void }) {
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

  const button = 'px-3 py-2 rounded text-sm border border-border bg-surface text-text-primary disabled:opacity-40'
  return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-sm rounded-lg border border-border bg-elevated p-4 flex flex-col gap-3 text-text-primary">
            <div className="font-bold">{diameter
              ? __uiText("components.WearCorrection.title_diameter.1", "X correction, diameters (mm)")
              : __uiText("components.WearCorrection.title_radius.1", "X correction, radius values (mm)")}</div>
            <label className="flex justify-between items-center gap-2 text-sm">
              {__uiText("components.WearCorrection.target.1", "Required size")}
              <input inputMode="decimal" className="input-field py-1 w-32 font-mono" value={target} onChange={e => setTarget(e.target.value)} />
            </label>
            <label className="flex justify-between items-center gap-2 text-sm">
              {__uiText("components.WearCorrection.actual.1", "Measured size")}
              <input inputMode="decimal" className="input-field py-1 w-32 font-mono" value={actual} onChange={e => setActual(e.target.value)} />
            </label>
            <div className="text-sm font-mono">
              {__uiText("components.WearCorrection.shift.1", "Tool shift (radius):")} {Number.isFinite(delta) ? delta.toFixed(3) : '—'}
            </div>
            <div className="text-xs text-text-muted">
              {__uiText("components.WearCorrection.hint.1", "Required size is filled from the screen; change it if X has moved. Nothing moves now. Run the finishing pass again. Limit: 0.5 mm.")}
            </div>
            {error && <div className="text-sm text-red-500">{__uiText("components.WearCorrection.error.1", "The controller did not accept the command")}</div>}
            {applied !== null && <div className="text-sm font-mono">{__uiText("components.WearCorrection.applied.1", "Applied, shift:")} {applied}</div>}
            <div className="text-sm font-bold">{__uiText("components.WearCorrection.spindle.1", "Turn the spindle on before resuming.")}</div>
            <div className="flex gap-2 justify-end flex-wrap">
              <button type="button" className={button} onClick={onClose}>
                {__uiText("components.WearCorrection.close.1", "Close")}
              </button>
              <button type="button" className={button} disabled={busy || !valid} onClick={() => void apply()}>
                {__uiText("components.WearCorrection.apply.1", "Apply")}
              </button>
              <button type="button" className={button} disabled={job.disabled || busy || actual !== ''} onClick={() => { if (job.resume()) onClose() }}>
                {__uiText("components.WearCorrection.resume.1", "Resume G-code")}
              </button>
            </div>
          </div>
        </div>
  )
}
