"use client";

// Shown when merging roads that have different road types (highway=…): asks which type the
// merged road gets, then merges. Offers the types already on the selected roads plus any other.

import { useState } from "react";
import { X } from "lucide-react";
import { joinSelectedWays, mergeParallelSelected } from "./selectionOps";
import type { EditorStore } from "./useEditorStore";

const buttonClass =
  "inline-flex items-center justify-center gap-1.5 rounded-lg border border-[color:var(--border)] bg-[color:var(--surface-2)] px-3 py-1.5 text-[12px] font-medium text-[color:var(--text-primary)] transition hover:bg-[color:var(--surface-3)] disabled:opacity-40";
const primaryClass =
  "inline-flex items-center justify-center gap-1.5 rounded-lg border border-[color:var(--orange-400)]/30 bg-[color:var(--orange-500)]/12 px-3 py-1.5 text-[12px] font-medium text-[color:var(--orange-400)] transition hover:bg-[color:var(--orange-500)]/20 disabled:opacity-40";
const inputClass =
  "w-full rounded-md border border-[color:var(--border)] bg-[color:var(--surface-1)] px-2.5 py-1.5 text-[12px] text-[color:var(--text-primary)] outline-none focus:border-[color:var(--orange-400)]/50";

const OTHER = "__other__";

export default function JoinRoadTypeDialog({ store, onClose }: { store: EditorStore; onClose: () => void }) {
  const draft = store.joinDraft!;
  const [choice, setChoice] = useState(draft.options[0]);
  const [custom, setCustom] = useState("");
  const value = choice === OTHER ? custom.trim() : choice;
  const parallel = draft.mode === "parallel";
  const name = (id: number) => store.graph.way(id)?.tags.name || `way ${id}`;
  // Which line survives: default is the one with more nodes (usually the better-drawn one).
  const [keepId, setKeepId] = useState(() => [...draft.wayIds].sort((a, b) => (store.graph.way(b)?.nodeIds.length ?? 0) - (store.graph.way(a)?.nodeIds.length ?? 0))[0]);

  return (
    <div className="fixed inset-0 z-[2000] flex items-center justify-center bg-black/40" onMouseDown={onClose}>
      <div className="w-[360px] rounded-xl border border-[color:var(--border)] bg-[color:var(--surface-1)] p-4 shadow-2xl" onMouseDown={(e) => e.stopPropagation()}>
        <div className="mb-2 flex items-start justify-between gap-2">
          <div>
            <h2 className="text-[14px] font-semibold text-[color:var(--text-primary)]">{parallel ? "Merge duplicate roads" : `Merge ${draft.wayIds.length} roads`}</h2>
            <p className="mt-1 text-[12px] text-[color:var(--text-muted)]">{parallel ? "These two roads run side by side in the same direction. One line is kept and the other is removed." : "These roads have different road types. Which type should the merged road be?"}</p>
          </div>
          <button onClick={onClose} aria-label="Close"><X className="h-4 w-4" /></button>
        </div>
        {parallel && (
          <div className="flex flex-col gap-1.5 py-2">
            <div className="text-[11px] text-[color:var(--text-muted)]">Keep this line:</div>
            {draft.wayIds.map((id) => (
              <label key={id} className="flex items-center gap-2 text-[12px] text-[color:var(--text-primary)]">
                <input type="radio" name="parallel-keep" checked={keepId === id} onChange={() => setKeepId(id)} />
                {name(id)} <span className="text-[color:var(--text-muted)]">({store.graph.way(id)?.nodeIds.length} points, {store.graph.way(id)?.tags.highway ?? "no type"})</span>
              </label>
            ))}
            <div className="pt-1 text-[11px] text-[color:var(--text-muted)]">Road type of the result:</div>
          </div>
        )}
        <div className="flex flex-col gap-1.5 py-2">
          {draft.options.map((o) => (
            <label key={o} className="flex items-center gap-2 text-[12px] text-[color:var(--text-primary)]">
              <input type="radio" name="join-highway" checked={choice === o} onChange={() => setChoice(o)} />
              <span className="font-mono">highway={o}</span>
            </label>
          ))}
          <label className="flex items-center gap-2 text-[12px] text-[color:var(--text-primary)]">
            <input type="radio" name="join-highway" checked={choice === OTHER} onChange={() => setChoice(OTHER)} />
            Another type
          </label>
          {choice === OTHER && (
            <input autoFocus className={inputClass} placeholder="e.g. tertiary" value={custom} onChange={(e) => setCustom(e.target.value)} />
          )}
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button className={buttonClass} onClick={onClose}>Cancel</button>
          <button
            className={primaryClass}
            disabled={!/^[a-z_]+$/.test(value)}
            onClick={() => {
              if (parallel) mergeParallelSelected(store, keepId, draft.wayIds.find((w) => w !== keepId)!, value);
              else joinSelectedWays(store, draft.wayIds, value);
              onClose();
            }}
          >
            Merge
          </button>
        </div>
      </div>
    </div>
  );
}
