"use client";

// Stacked roads — scans everything loaded for roads drawn on top of (or right beside) each other and
// lists every pair so they can be cleaned up one by one: show it, merge the two into one (asks which
// line to keep and the road type), or delete one. Select a road first and tick "Only the selected road"
// to see just what is hiding under it.

import { useDeferredValue, useMemo, useState } from "react";
import { findStackedWays, type StackedPair } from "../lib/stackedWays";
import { removeWayAndOrphans } from "../lib/validation";
import type { EditorStore } from "../useEditorStore";
import PanelShell from "./PanelShell";

const btn =
  "rounded-md border border-[color:var(--border)] bg-[color:var(--surface-1)] px-2 py-1 text-[11px] text-[color:var(--text-primary)] transition hover:bg-[color:var(--surface-3)] disabled:opacity-40";

const KIND = {
  stacked: { label: "Exact duplicate", color: "#ff1744" },
  parallel: { label: "Side by side", color: "#ff9100" },
  fork: { label: "Forked branch", color: "#d500f9" },
} as const;

const pairKey = (p: StackedPair) => `${p.kind}:${p.a.id}:${p.b.id}`;

export default function StackedRoadsPanel({ store, onClose }: { store: EditorStore; onClose: () => void }) {
  const graph = useDeferredValue(store.graph);
  const all = useMemo(() => findStackedWays(graph).sort((x, y) => y.overlapMeters - x.overlapMeters), [graph]);
  const [ignored, setIgnored] = useState<Set<string>>(new Set());
  const [onlySelected, setOnlySelected] = useState(false);
  const selectedWays = store.selection.filter((s) => s.type === "way").map((s) => s.id);
  const canEdit = !!store.changeset;

  const pairs = all.filter((p) => !ignored.has(pairKey(p)) && (!onlySelected || selectedWays.includes(p.a.id) || selectedWays.includes(p.b.id)));
  const counts = { stacked: 0, parallel: 0, fork: 0 };
  for (const p of pairs) counts[p.kind]++;

  const label = (id: number) => {
    const w = graph.way(id);
    return `${w?.tags.name || "(unnamed)"} · ${w?.tags.highway ?? "?"} · #${id}`;
  };

  function show(p: StackedPair) {
    store.select({ type: "way", id: p.a.id }, false);
    store.setSelection([
      { type: "way", id: p.a.id },
      { type: "way", id: p.b.id },
    ]);
    const pts = p.stretches.flat();
    if (pts.length) {
      const lats = pts.map((q) => q.lat);
      const lons = pts.map((q) => q.lon);
      store.fitBounds({ minLat: Math.min(...lats), maxLat: Math.max(...lats), minLon: Math.min(...lons), maxLon: Math.max(...lons) });
    } else store.focusOn(p.location.lat, p.location.lon, 19);
  }

  function merge(p: StackedPair) {
    show(p);
    const types = [...new Set([p.a, p.b].map((w) => w.tags.highway).filter((h): h is string => !!h))];
    store.setJoinDraft({ wayIds: [p.a.id, p.b.id], options: types.length ? types : ["residential"], mode: "parallel" });
  }

  function remove(wayId: number) {
    store.commitGraph(removeWayAndOrphans(store.graph, wayId));
    store.setSelection([]);
  }

  return (
    <PanelShell title={`Stacked roads (${pairs.length})`} onClose={onClose}>
      <p className="text-[11px] text-[color:var(--text-muted)]">
        Roads drawn on top of each other in the loaded area. They double-draw, break routing and cause save conflicts. Load more area to scan more.
      </p>
      {!canEdit && <div className="rounded-md bg-[color:var(--surface-1)] px-2 py-1.5 text-[11px] text-[color:var(--text-warning)]">Start an editing session to merge or delete.</div>}
      <label className="flex items-center gap-2 text-[11px] text-[color:var(--text-secondary)]">
        <input type="checkbox" checked={onlySelected} onChange={(e) => setOnlySelected(e.target.checked)} />
        Only the selected road{selectedWays.length ? ` (${selectedWays.length})` : " — select one first"}
      </label>
      <div className="flex flex-wrap gap-2 text-[11px]">
        {(Object.keys(KIND) as (keyof typeof KIND)[]).map((k) => (
          <span key={k} className="inline-flex items-center gap-1 text-[color:var(--text-muted)]">
            <span className="h-2 w-2 rounded-full" style={{ background: KIND[k].color }} />
            {KIND[k].label}: {counts[k]}
          </span>
        ))}
      </div>

      {pairs.length === 0 ? (
        <div className="rounded-md border border-dashed border-[color:var(--border)] p-3 text-center text-[11px] text-[color:var(--text-muted)]">
          {all.length === 0 ? "No stacked roads in the loaded area." : "Nothing left to show with these settings."}
        </div>
      ) : (
        <ul className="flex flex-col gap-2">
          {pairs.slice(0, 200).map((p) => (
            <li key={pairKey(p)} className="rounded-md border border-[color:var(--border)] bg-[color:var(--surface-1)] p-2">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="inline-flex items-center gap-1 font-semibold text-[color:var(--text-primary)]">
                  <span className="h-2 w-2 rounded-full" style={{ background: KIND[p.kind].color }} />
                  {KIND[p.kind].label}
                </span>
                <span className="text-[color:var(--text-muted)]">{Math.round(p.overlapMeters)} m</span>
              </div>
              <div className="mt-1 text-[11px] text-[color:var(--text-secondary)]">{label(p.a.id)}</div>
              <div className="text-[11px] text-[color:var(--text-secondary)]">{label(p.b.id)}</div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <button className={btn} onClick={() => show(p)}>Show</button>
                <button className={btn} disabled={!canEdit} onClick={() => merge(p)} title="Keep one line and set the road type">Merge…</button>
                <button className={btn} disabled={!canEdit} onClick={() => remove(p.a.id)} title={`Delete #${p.a.id}`}>Delete first</button>
                <button className={btn} disabled={!canEdit} onClick={() => remove(p.b.id)} title={`Delete #${p.b.id}`}>Delete second</button>
                <button className={btn} onClick={() => setIgnored(new Set(ignored).add(pairKey(p)))} title="Hide this pair (not a duplicate)">Not a duplicate</button>
              </div>
            </li>
          ))}
          {pairs.length > 200 && <li className="text-center text-[11px] text-[color:var(--text-muted)]">Showing the 200 largest overlaps of {pairs.length}.</li>}
        </ul>
      )}
    </PanelShell>
  );
}
