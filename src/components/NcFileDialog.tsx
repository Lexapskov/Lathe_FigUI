import { uiText as __uiText } from '../lib/i18n'
import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { useMachineStore } from '../store'
import { useGCodeStore } from '../store/gcode'
import { listFiles } from '../lib/http'

type NcFile = { path: string; name: string; sd: boolean }

/** .nc files from the root of the controller memory and the SD card. */
export function NcFileDialog({ onClose }: { onClose: () => void }) {
  const sdRoot = useMachineStore(s => s.espInfo?.primarySd ?? '/sd/')
  const loadFile = useGCodeStore(s => s.loadFile)
  const [files, setFiles] = useState<NcFile[] | null>(null)
  const [error, setError] = useState(false)
  const dialogRef = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = dialogRef.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])

  useEffect(() => {
    let alive = true
    const root = sdRoot.endsWith('/') ? sdRoot : `${sdRoot}/`
    const read = (dir: string, prefix: string, sd: boolean) => listFiles(dir, sd ? 'sd' : 'local').then(result =>
      result.files
        .filter(file => !file.isDir && /\.nc$/i.test(file.name))
        .map(file => ({ path: prefix + file.name, name: file.name, sd })))
    // A missing SD card must not hide the files in controller memory
    void Promise.allSettled([read('/', '/littlefs/', false), read(root, root, true)]).then(results => {
      if (!alive) return
      setFiles(results.flatMap(r => r.status === 'fulfilled' ? r.value : []).sort((a, b) => a.name.localeCompare(b.name)))
      setError(results.every(r => r.status === 'rejected'))
    })
    return () => { alive = false }
  }, [sdRoot])

  return (
    <dialog ref={dialogRef} onCancel={event => { event.preventDefault(); onClose() }}
      onKeyDown={event => event.stopPropagation()}
      className="m-auto w-[calc(100%-2rem)] max-w-md max-h-[calc(100svh-2rem)] overflow-y-auto rounded-xl border border-border bg-surface p-4 text-text-primary shadow-2xl backdrop:bg-black/60">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{__uiText("components.NcFileDialog.title.1", "Open a .nc file")}</h2>
        <button type="button" className="btn btn-ghost h-11 w-11 shrink-0 p-0" onClick={onClose}
          aria-label={__uiText("components.NcFileDialog.close.1", "Close")}><X size={20} /></button>
      </div>
      {files === null && <p className="text-text-muted">{__uiText("components.NcFileDialog.loading.1", "Reading the file list…")}</p>}
      {error && <p role="alert" className="text-danger">{__uiText("components.NcFileDialog.error.1", "Failed to read the file list")}</p>}
      {files?.length === 0 && !error && <p className="text-text-muted">{__uiText("components.NcFileDialog.empty.1", "No .nc files found")}</p>}
      <div className="flex flex-col gap-2">
        {files?.map(file => (
          <button type="button" key={file.path} className="btn btn-ghost min-h-12 w-full justify-between gap-3 bg-elevated text-left text-base"
            onClick={() => { onClose(); void loadFile(file.path) }}>
            <span className="min-w-0 break-all font-mono">{file.name}</span>
            {file.sd && <span className="shrink-0 text-xs text-text-muted">SD</span>}
          </button>
        ))}
      </div>
    </dialog>
  )
}
