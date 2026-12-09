import { useEffect, useRef, useState } from 'react'
import { Send } from '../icons'
import { lineRefusalReason, sendRaw, sendRealtime } from '../lib/ws'
import { useTerminalStore, type LineKind } from '../store/terminal'
import { useMachineStore } from '../store'

const KIND_CLASS: Record<LineKind, string> = {
  error: 'text-danger',
  alarm: 'text-warn',
  info: 'text-info',
  ok: 'text-ok',
  status: 'text-text-dim',
  normal: 'text-text-primary',
}

export function MiniTerminal() {
  const lines = useTerminalStore(s => s.lines)
  const history = useTerminalStore(s => s.history)
  const pushHistory = useTerminalStore(s => s.pushHistory)
  const appendLine = useTerminalStore(s => s.appendLine)
  const startupPending = useMachineStore(s => s.startupPending)

  const [input, setInput] = useState('')
  const [histIdx, setHistIdx] = useState(-1)
  const logRef = useRef<HTMLDivElement>(null)

  const recentLines = lines.filter(l => l.text.trim() !== 'ok').slice(-25)
  const recentHistory = history.slice(0, 10)

  useEffect(() => {
    if (logRef.current) {
      logRef.current.scrollTop = logRef.current.scrollHeight
    }
  }, [lines])

  function submit(overrideCmd?: string) {
    const raw = (overrideCmd ?? input).trim()
    if (!raw) return
    if (raw === '\x18') {
      sendRealtime(0x18)
      if (!overrideCmd) setInput('')
      return
    }
    pushHistory(raw)
    setHistIdx(-1)
    appendLine(`> ${raw}`)
    const refusal = lineRefusalReason()
    if (refusal) {
      appendLine(refusal)
    } else if (!sendRaw(raw)) {
      appendLine('Не удалось отправить команду (нет связи или станок занят)')
    }
    if (!overrideCmd) setInput('')
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    e.stopPropagation()
    if (e.key === 'Enter') {
      e.preventDefault()
      submit()
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (history.length === 0) return
      const next = Math.min(histIdx + 1, history.length - 1)
      setHistIdx(next)
      setInput(history[next] ?? '')
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (histIdx <= 0) {
        setHistIdx(-1)
        setInput('')
      } else {
        const next = histIdx - 1
        setHistIdx(next)
        setInput(history[next] ?? '')
      }
    }
  }

  return (
    <div className="panel flex flex-col shrink-0 overflow-hidden">
      <div
        ref={logRef}
        className="h-32 overflow-y-auto px-2.5 py-1.5 font-mono text-xs leading-snug bg-surface/60 select-text"
      >
        {recentLines.length === 0 ? (
          <div className="text-text-dim italic">Терминал готов к вводу команд...</div>
        ) : (
          recentLines.map((l, i) => (
            <div key={i} className={`whitespace-pre-wrap break-all ${KIND_CLASS[l.kind] ?? 'text-text-primary'}`}>
              {l.text}
            </div>
          ))
        )}
      </div>

      {recentHistory.length > 0 && (
        <div className="flex items-center gap-1 px-2 py-1 border-t border-border/60 bg-elevated/40 overflow-x-auto no-scrollbar">
          {recentHistory.map((cmd, idx) => (
            <button
              key={`${cmd}-${idx}`}
              type="button"
              onClick={() => setInput(cmd)}
              onDoubleClick={() => submit(cmd)}
              title="Клик — подставить в строку, двойной клик — выполнить"
              className="shrink-0 px-1.5 py-0.5 rounded bg-surface border border-border text-[11px] font-mono text-text-muted hover:text-accent hover:border-accent/50 transition-colors"
            >
              {cmd}
            </button>
          ))}
        </div>
      )}

      <div className="flex items-center gap-1.5 p-1.5 border-t border-border bg-surface">
        <input
          type="text"
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={startupPending}
          placeholder="Введите G-code или $ команду..."
          className="flex-1 min-w-0 bg-elevated border border-border rounded px-2.5 py-1 text-sm font-mono text-text-primary focus:outline-none focus:border-accent"
        />
        <button
          type="button"
          disabled={!input.trim() || startupPending}
          onClick={() => submit()}
          className="px-3 py-1 rounded bg-accent text-white text-sm font-medium hover:bg-accent/90 disabled:opacity-40 flex items-center gap-1 shrink-0"
        >
          <Send size={13} />
          <span>Send</span>
        </button>
      </div>
    </div>
  )
}
