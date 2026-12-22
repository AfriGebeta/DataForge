"use client";

// Road widths in the map editor: your share of road pieces is drawn over the map. Click a piece (or press
// Next), compare its width/lanes with the imagery, then Save / "It's right". The map stays fully editable:
// turn "Pick roads" off to select and reshape the editor's own roads, fix the geometry, save the changeset.

import Link from "next/link";
import { useState } from "react";
import { loadAround } from "../navigate";
import { roadMiddle, type RoadScope, type RoadShow } from "../lib/roadWidths";
import type { RoadPiece, RoadStatus } from "../road-widths/api";
import type { EditorStore } from "../useEditorStore";
import PanelShell from "./PanelShell";

const btn =
  "rounded-lg border border-[color:var(--border)] bg-[color:var(--surface-2)] px-3 py-1.5 text-[12px] font-medium text-[color:var(--text-primary)] transition hover:bg-[color:var(--surface-3)] disabled:opacity-40";
const primary =
  "rounded-lg border border-[color:var(--orange-400)]/30 bg-[color:var(--orange-500)]/12 px-3 py-1.5 text-[12px] font-medium text-[color:var(--orange-400)] transition hover:bg-[color:var(--orange-500)]/20 disabled:opacity-40";
const field =
  "w-full rounded-md border border-[color:var(--border)] bg-[color:var(--surface-1)] px-2 py-1 text-[12px] text-[color:var(--text-primary)]";

export default function RoadWidthsPanel({ store, onClose }: { store: EditorStore; onClose: () => void }) {
  const rw = store.roadWidths;
  const [advance, setAdvance] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);

  function show(p: RoadPiece) {
    const m = roadMiddle(p);
    store.focusOn(m.lat, m.lon, Math.max(store.mapRef.current?.getZoom() ?? 0, 18));
    // Load the OSM roads there too so the geometry can be edited, but never over unsaved edits.
    if (store.autoLoad && !store.hasUnsavedChanges) loadAround(store, m.lat, m.lon, 18);
  }
  function goNext() {
    const c = store.mapRef.current?.getCenter();
    const n = rw.nextTodo(c ? { lat: c.lat, lon: c.lng } : undefined);
    if (!n) {
      setMsg(rw.wholeList ? "Nothing left to do — all done." : "Nothing left in view — pan on, or switch to My roads.");
      return;
    }
    setMsg(null);
    rw.setSelectedId(n.id);
    show(n);
  }
  const sel = rw.selected;

  return (
    <PanelShell title="Road widths" onClose={onClose}>
      <div className="grid grid-cols-2 gap-2">
        <label className="text-[11px] text-[color:var(--text-muted)]">Whose
          <select className={field} value={rw.scope} onChange={(e) => { rw.setScope(e.target.value as RoadScope); rw.setSelectedId(null); }}>
            <option value="me">My roads</option>
            <option value="all">Everyone&apos;s (in view)</option>
            <option value="unassigned">Not handed out (in view)</option>
          </select>
        </label>
        <label className="text-[11px] text-[color:var(--text-muted)]">Show
          <select className={field} value={rw.show} onChange={(e) => rw.setShow(e.target.value as RoadShow)}>
            <option value="todo">Still to do</option>
            <option value="all">All</option>
          </select>
        </label>
      </div>

      <label className="flex items-center gap-2 text-[11px] text-[color:var(--text-secondary)]">
        <input type="checkbox" checked={rw.pick} onChange={() => rw.setPick(!rw.pick)} />
        Pick roads (turn off to edit the map&apos;s own roads)
      </label>

      <div className="flex items-center justify-between text-[11px] text-[color:var(--text-muted)]">
        <span>
          {rw.loading ? "Loading…" : `${rw.done.toLocaleString()} of ${rw.pieces.length.toLocaleString()} done`}
          {rw.pieces.length < rw.total ? ` (showing ${rw.pieces.length.toLocaleString()} of ${rw.total.toLocaleString()})` : ""}
        </span>
        <button className={btn} onClick={goNext} disabled={rw.pieces.length === 0}>Next to do ›</button>
      </div>
      {!rw.wholeList && rw.pieces.length === 0 && !rw.loading ? (
        <div className="text-[11px] text-[color:var(--text-muted)]">Zoom in to street level to see roads here.</div>
      ) : null}
      {rw.scope === "me" && !rw.loading && rw.pieces.length === 0 && !rw.error ? (
        <div className="text-[11px] text-[color:var(--text-muted)]">Nothing is handed out to you yet.</div>
      ) : null}
      {rw.error ? <div className="text-[11px] text-red-400">{rw.error}</div> : null}
      {msg ? <div className="text-[11px] text-[color:var(--text-secondary)]">{msg}</div> : null}

      {sel ? (
        <Editor key={sel.id} piece={sel} advance={advance} setAdvance={setAdvance} store={store} onDone={(wentOn) => { if (wentOn) goNext(); }} />
      ) : (
        <div className="rounded-md bg-[color:var(--surface-1)] px-2.5 py-2 text-[11px] text-[color:var(--text-secondary)]">
          Click a coloured road on the map, or press <b>Next to do</b>. Green = measured, amber = estimated, grey = no width, blue = verified, purple = corrected.
        </div>
      )}

      {rw.isAdmin ? (
        <Link href="/osm-editor/road-widths" className="text-[11px] underline text-[color:var(--text-muted)]">
          Split roads between people →
        </Link>
      ) : null}
    </PanelShell>
  );
}

function Editor({ piece, advance, setAdvance, store, onDone }: { piece: RoadPiece; advance: boolean; setAdvance: (v: boolean) => void; store: EditorStore; onDone: (wentOn: boolean) => void }) {
  const rw = store.roadWidths;
  const [width, setWidth] = useState(piece.widthM?.toString() ?? "");
  const [lanes, setLanes] = useState(piece.lanes?.toString() ?? "");
  const [note, setNote] = useState(piece.note);
  const [whole, setWhole] = useState(false);
  const [busy, setBusy] = useState(false);

  const w = width.trim() === "" ? null : Number(width);
  const l = lanes.trim() === "" ? null : Number(lanes);
  const invalid = (w !== null && !(w >= 1 && w <= 80)) || (l !== null && !(Number.isInteger(l) && l >= 0 && l <= 16));

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    rw.setError(null);
    try {
      await fn();
      onDone(advance);
    } catch (e) {
      rw.setError(e instanceof Error ? e.message : "Save failed");
    } finally {
      setBusy(false);
    }
  }
  const save = (status: RoadStatus) => run(() => rw.save(piece.id, { widthM: w, lanes: l, status, note, wholeWay: whole }));

  return (
    <section className="flex flex-col gap-2 rounded-lg border border-[color:var(--border)] bg-[color:var(--surface-1)] p-2.5">
      <div>
        <div className="text-[13px] font-semibold text-[color:var(--text-primary)]">{piece.name || "(unnamed road)"}</div>
        <div className="text-[11px] text-[color:var(--text-muted)]">
          {piece.highway} · {piece.direction.replace("_", " ")}
          {piece.assignedToName ? <> · for <b>{piece.assignedToName}</b></> : null}
        </div>
      </div>
      <div className="text-[11px] text-[color:var(--text-secondary)]">
        Run result: <b>{piece.origWidthM != null ? `${piece.origWidthM} m` : "no width"}</b>, <b>{piece.origLanes != null ? `${piece.origLanes} lanes` : "no lanes"}</b> ({piece.source}
        {piece.source === "measured" ? `, ${piece.imagesUsed}/${piece.imagesTried} photos, ${piece.confidence}` : ""}).
        {piece.status !== "unreviewed" ? <> Now <b>{piece.status}</b>.</> : null}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="text-[11px] text-[color:var(--text-muted)]">Width (m)
          <input className={field} inputMode="decimal" value={width} onChange={(e) => setWidth(e.target.value)} placeholder="e.g. 9.5" />
        </label>
        <label className="text-[11px] text-[color:var(--text-muted)]">Lanes (total)
          <input className={field} inputMode="numeric" value={lanes} onChange={(e) => setLanes(e.target.value)} placeholder="e.g. 2" />
        </label>
      </div>
      <input className={field} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional)" />
      {piece.osmWayId ? (
        <label className="flex items-center gap-2 text-[11px] text-[color:var(--text-secondary)]">
          <input type="checkbox" checked={whole} onChange={(e) => setWhole(e.target.checked)} />
          Apply to every piece of this OSM way
        </label>
      ) : null}
      <label className="flex items-center gap-2 text-[11px] text-[color:var(--text-secondary)]">
        <input type="checkbox" checked={advance} onChange={(e) => setAdvance(e.target.checked)} />
        Go to the next road after saving
      </label>
      {invalid ? <div className="text-[11px] text-red-400">Width must be 1–80 m and lanes a whole number 0–16.</div> : null}
      <div className="flex flex-wrap gap-2">
        <button className={primary} disabled={busy || invalid} onClick={() => save("corrected")}>Save correction</button>
        <button className={btn} disabled={busy || invalid} onClick={() => save("verified")}>It&apos;s right</button>
        <button className={btn} disabled={busy || piece.status === "unreviewed"} onClick={() => run(() => rw.reset(piece.id))}>Reset</button>
        <button className={btn} onClick={() => rw.setSelectedId(null)}>Close</button>
      </div>
    </section>
  );
}
