import { uiText as __uiText } from '../lib/i18n'
import { useState } from 'react'
import { ChevronDown, ChevronRight } from '../icons'
import { OverridesPanel } from './JogPad'

const _KEEP_I18N_KEYS = [
  __uiText("components.TabletAccordion.overrides.2", "Overrides"),
  __uiText("components.TabletAccordion.spindle_overrides.1", "Spindle & Overrides"),
  __uiText("components.TabletAccordion.spindle_overrides.2", "Spindle & Overrides"),
]
void _KEEP_I18N_KEYS

export function CollapsibleOverrides({ isTablet = false }: { isTablet?: boolean }) {
  const [open, setOpen] = useState(false)

  return (
    <div className="panel flex flex-col shrink-0 overflow-hidden">
      <button
        type="button"
        className={`panel-header text-left font-bold cursor-pointer flex justify-between items-center ${
          isTablet ? 'text-xl py-3.5' : 'text-base py-2.5'
        } ${open ? 'border-b border-border' : ''}`}
        onClick={() => setOpen(v => !v)}
      >
        <span className="uppercase tracking-wide">
          {__uiText("components.TabletAccordion.overrides.1", "Overrides")}
        </span>
        {open ? <ChevronDown size={isTablet ? 22 : 18} /> : <ChevronRight size={isTablet ? 22 : 18} />}
      </button>
      {open && (
        <div className="flex flex-col gap-0 p-0 max-h-[45vh] overflow-y-auto">
          <OverridesPanel className="border-none shadow-none p-0" isTablet={isTablet} />
        </div>
      )}
    </div>
  )
}
