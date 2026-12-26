import { isBusy, useEditor } from "./store"
import { needsSelection, startTool, tools } from "./tools"

export function Toolbar() {
  const tool = useEditor(s => s.tool), busy = useEditor(isBusy), selected = useEditor(s => s.selection.size > 0)
  return <div role="toolbar" aria-label="Công cụ"
    className="flex shrink-0 gap-0.5 overflow-auto border-line bg-surface px-1 py-1.5 max-md:border-b md:w-17 md:flex-col md:border-r">
    {tools.map(({ id, name, key, hint, Icon }) => <button key={id} type="button" title={hint} aria-pressed={id === tool}
      disabled={busy && !(tool === "ruler" && id === "select") || needsSelection(id) && !selected} onClick={() => startTool(id)}
      className="flex min-h-11.5 shrink-0 flex-col items-center justify-center gap-px rounded text-[11px] font-medium whitespace-nowrap enabled:hover:bg-panel disabled:cursor-not-allowed disabled:opacity-50 aria-pressed:bg-accent-soft aria-pressed:text-accent max-md:w-15">
      <Icon className="size-4.25" strokeWidth={1.7} aria-hidden="true" />
      <span>{name} <span className="text-muted">{key}</span></span>
    </button>)}
  </div>
}
