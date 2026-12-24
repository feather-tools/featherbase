// Where a person drops a spreadsheet, or clicks to pick one.
import { useRef, useState, type ReactNode } from 'react'

/** `disabled`: a run is out, and its answer is about the file already here. */
export function FileDrop({ onFile, disabled = false, children }: { onFile: (file: File) => void; disabled?: boolean; children: ReactNode }) {
  const [dragging, setDragging] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  return (
    <div
      data-testid="iw-dropzone"
      onClick={() => input.current?.click()}
      onDragOver={(e) => {
        e.preventDefault()
        setDragging(true)
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault()
        setDragging(false)
        const file = e.dataTransfer.files[0]
        if (file && !disabled) onFile(file)
      }}
      className={`mb-4 cursor-pointer rounded-md border-2 border-dashed px-4 py-6 text-center text-sm transition-colors ${
        dragging
          ? 'border-action bg-action-tint text-action'
          : 'border-border-control text-ink-muted hover:border-action'
      }`}
    >
      {children}
      <input
        ref={input}
        type="file"
        disabled={disabled}
        accept=".csv,.tsv,.xlsx,.xlsm,.xls"
        aria-label="Spreadsheet to import"
        data-testid="iw-file-input"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0]
          // The same file can be picked again, after it was corrected.
          e.target.value = ''
          if (file) onFile(file)
        }}
      />
    </div>
  )
}
