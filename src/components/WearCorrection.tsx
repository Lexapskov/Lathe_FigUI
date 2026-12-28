import { uiText as __uiText } from '../lib/i18n'
import { useState } from 'react'
import { useMachineStore } from '../store'
import { sendCommand } from '../lib/http'

/** Size correction at an M0 pause: shifts the work offset in X, nothing moves. */
export function WearCorrection() {
  const state = useMachineStore(s => s.status.state)
  const screenX = useMachineStore(s => (s.status as { dro?: { x?: number } }).dro?.x ?? s.status.wpos.x)
  const [open, setOpen] = useState(false)
  const [target, setTarget] = useState('')
  const [actual, setActual] = useState('')
  const [total, setTotal] = useState<number | null>(null)
  const [error, setError] = useState(false)
  const [busy, setBusy] = useState(false)
  if (state !== 'Hold' && state !== 'Idle') return null

  const diameter = localStorage.getItem('lathe.xDiameterMode') === 'true'
  const num = (v: string) => (v.trim() === '' ? NaN : Number(v.replace(',', '.')))
  // The required size starts as the screen value: after a Z-only retract it is the size just cut.
  // FluidNC works in radius: a diameter is halved
  const delta = (num(target) - num(actual)) / (diameter ? 2 : 1)
  const shown = diameter ? screenX * 2 : screenX
  const valid = Number.isFinite(delta) && Math.abs(delta) <= 0.5 && delta !== 0

  async function send(value: string) {
    setBusy(true)
    setError(false)
    try {
      const reply = await sendCommand('$DRO/Wear' + value, 5000)
      const match = /DRO wear X=(-?[\d.]+)/.exec(String(reply))
      if (!match) throw new Error('rejected')
      setTotal(Number(match[1]))
      if (value) { setActual('') }
    } catch {
      setError(true)
    }
    setBusy(false)
  }

  const button = 'px-3 py-2 rounded text-sm border border-border bg-surface text-text-primary disabled:opacity-40'
  return (
    <>
      <button type="button" className={button} onClick={() => { setTarget(shown.toFixed(3)); setActual(''); setOpen(true); void send('') }}>
        {__uiText("components.WearCorrection.open.1", "Size correction")}
      </button>
      {open && (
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
            <div className="text-sm font-mono">
              {__uiText("components.WearCorrection.total.1", "Accumulated:")} {total === null ? '—' : total.toFixed(3)}
            </div>
            <div className="text-xs text-text-muted">
              {__uiText("components.WearCorrection.hint.1", "Required size is filled from the screen; change it if X has moved. Nothing moves now. Run the finishing pass again. Limit: 0.5 mm.")}
            </div>
            {error && <div className="text-sm text-red-500">{__uiText("components.WearCorrection.error.1", "The controller did not accept the command")}</div>}
            <div className="flex gap-2 justify-end flex-wrap">
              <button type="button" className={button} disabled={busy || !total || Math.abs(total) > 0.5} onClick={() => total && void send('=X' + (-total).toFixed(3))}>
                {__uiText("components.WearCorrection.undo.1", "Undo all")}
              </button>
              <button type="button" className={button} onClick={() => setOpen(false)}>
                {__uiText("components.WearCorrection.close.1", "Close")}
              </button>
              <button type="button" className={button} disabled={busy || !valid} onClick={() => void send('=X' + delta.toFixed(3))}>
                {__uiText("components.WearCorrection.apply.1", "Apply")}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
