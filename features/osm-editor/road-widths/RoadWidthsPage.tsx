"use client";

/* eslint-disable react-hooks/set-state-in-effect */

// Road widths — ~100 m road pieces with a width and lane count from the Mapillary road-width run.
// Green = measured from photos, amber = estimated from neighbouring pieces, grey = no value yet.
// Click a piece, fix the width/lanes (or confirm it), and it turns purple (corrected) or blue (verified).

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type L from "leaflet";
import { GOOGLE_IMAGERY, IMAGERY } from "../lib/imagery";
import {
  downloadExport, fetchSummary, listRoads, resetRoad, saveRoad, verifyMany,
  type RoadPiece, type RoadStatus, type SummaryCount,
} from "./api";

const RoadWidthsMap = dynamic(() => import("./RoadWidthsMap"), {
  ssr: false,
  loading: () => <div className="flex h-full w-full items-center justify-center text-[12px] text-[color:var(--text-muted)]">Loading map…</div>,
});

const ALL_BASEMAPS = [...IMAGERY, ...GOOGLE_IMAGERY];

const input =
  "w-full rounded-md border border-[color:var(--border)] bg-[color:var(--surface-1)] px-2.5 py-1.5 text-[12px] text-[color:var(--text-primary)] outline-none focus:border-[color:var(--orange-400)]/50";
const btn =
  "inline-flex items-center justify-center gap-1.5 rounded-lg border border-[color:var(--border)] bg-[color:var(--surface-2)] px-3 py-1.5 text-[12px] font-medium text-[color:var(--text-primary)] transition hover:bg-[color:var(--surface-3)] disabled:opacity-40";
const primary = btn + " !border-[color:var(--orange-400)]/30 !bg-[color:var(--orange-500)]/15 !text-[color:var(--orange-400)]";
const MAX_LOADED = 6000;
const BASEMAP_KEY = "road-widths:basemap";

const SOURCES = [
  { id: "measured", label: "Measured", color: "#22c55e" },
  { id: "estimated", label: "Estimated", color: "#f59e0b" },
  { id: "none", label: "No value", color: "#9ca3af" },
];
const STATUSES = [
  { id: "unreviewed", label: "Not reviewed", color: "#64748b" },
  { id: "verified", label: "Verified", color: "#0ea5e9" },
  { id: "corrected", label: "Corrected", color: "#a855f7" },
];

function toggle(list: string[], v: string) {
  return list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
}

export default function RoadWidthsPage() {
  const [roads, setRoads] = useState<RoadPiece[]>([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState<SummaryCount[]>([]);
  const [highwayOptions, setHighwayOptions] = useState<string[]>([]);
  const [sources, setSources] = useState<string[]>([]);
  const [statuses, setStatuses] = useState<string[]>([]);
  const [highways, setHighways] = useState<string[]>([]);
  const [q, setQ] = useState("");
  const [qDebounced, setQDebounced] = useState("");
  const [view, setView] = useState<{ bbox: [number, number, number, number]; zoom: number } | null>(null);
  const [fitToken, setFitToken] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [basemap, setBasemap] = useState("osm");
  useEffect(() => {
    const saved = window.localStorage.getItem(BASEMAP_KEY);
    if (saved && ALL_BASEMAPS.some((b) => b.id === saved)) setBasemap(saved);
  }, []);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const abort = useRef<AbortController | null>(null);

  const selected = useMemo(() => roads.find((r) => r.id === selectedId) ?? null, [roads, selectedId]);

  const refreshSummary = useCallback(() => {
    void fetchSummary()
      .then((s) => {
        setCounts(s.counts ?? []);
        setHighwayOptions(s.highways ?? []);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Could not load summary"));
  }, []);
  useEffect(refreshSummary, [refreshSummary]);

  useEffect(() => {
    const t = setTimeout(() => setQDebounced(q.trim()), 350);
    return () => clearTimeout(t);
  }, [q]);

  const onView = useCallback((b: L.LatLngBounds, zoom: number) => {
    setView({ bbox: [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()], zoom });
  }, []);

  // A name search ignores the map view and jumps to the results.
  const searching = qDebounced !== "";
  const viewKey = view ? view.bbox.map((n) => n.toFixed(5)).join(",") : "";
  useEffect(() => {
    if (!view && !searching) return;
    abort.current?.abort();
    const ac = new AbortController();
    abort.current = ac;
    setLoading(true);
    listRoads({ bbox: searching ? undefined : view?.bbox, sources, statuses, highways, q: qDebounced, limit: MAX_LOADED }, ac.signal)
      .then((r) => {
        if (ac.signal.aborted) return;
        setRoads(r.data ?? []);
        setTotal(r.total ?? 0);
        setError(null);
        if (searching) setFitToken((n) => n + 1);
      })
      .catch((e) => {
        if (e?.name !== "AbortError") setError(e instanceof Error ? e.message : "Load failed");
      })
      .finally(() => setLoading(false));
    return () => ac.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewKey, searching, sources, statuses, highways, qDebounced]);

  function patchLocal(p: RoadPiece, whole: number) {
    setRoads((rs) => rs.map((r) => (r.id === p.id ? p : whole && p.osmWayId && r.osmWayId === p.osmWayId ? { ...r, widthM: p.widthM, lanes: p.lanes, status: p.status, note: p.note } : r)));
  }

  const totals = useMemo(() => {
    const by = (f: (c: SummaryCount) => boolean) => counts.filter(f).reduce((n, c) => n + c.count, 0);
    return {
      all: by(() => true),
      reviewed: by((c) => c.status !== "unreviewed"),
      corrected: by((c) => c.status === "corrected"),
      withValue: by((c) => c.source !== "none"),
    };
  }, [counts]);

  const visibleUnreviewedWithValue = roads.filter((r) => r.status === "unreviewed" && r.widthM != null);

  async function verifyVisible() {
    if (!visibleUnreviewedWithValue.length) return;
    if (!window.confirm(`Mark ${visibleUnreviewedWithValue.length} pieces on screen as correct?`)) return;
    try {
      await verifyMany(visibleUnreviewedWithValue.map((r) => r.id));
      const ids = new Set(visibleUnreviewedWithValue.map((r) => r.id));
      setRoads((rs) => rs.map((r) => (ids.has(r.id) ? { ...r, status: "verified" as RoadStatus } : r)));
      refreshSummary();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed");
    }
  }

  return (
    <div className="flex h-[calc(100vh-4rem)] min-h-[520px] w-full overflow-hidden">
      <div className="relative min-w-0 flex-1">
        <RoadWidthsMap roads={roads} selectedId={selectedId} onSelect={setSelectedId} onView={onView} fitToken={fitToken} basemap={basemap} />
        <select
          aria-label="Map background"
          className={input + " absolute right-3 top-3 z-[1000] !w-auto shadow"}
          value={basemap}
          onChange={(e) => {
            setBasemap(e.target.value);
            window.localStorage.setItem(BASEMAP_KEY, e.target.value);
          }}
        >
          {ALL_BASEMAPS.map((b) => (
            <option key={b.id} value={b.id}>{b.id.includes("satellite") ? "🛰 " : ""}{b.name}</option>
          ))}
        </select>
        <div className="pointer-events-none absolute left-3 top-3 z-[1000] rounded-md bg-[color:var(--surface-1)]/90 px-2.5 py-1.5 text-[11px] text-[color:var(--text-secondary)] shadow">
          {loading ? "Loading…" : `${roads.length.toLocaleString()} of ${total.toLocaleString()} pieces shown`}
          {!loading && total > roads.length ? " — zoom in or filter to see the rest" : ""}
        </div>
      </div>

      <aside className="flex w-[340px] shrink-0 flex-col gap-4 overflow-y-auto border-l border-[color:var(--border)] bg-[color:var(--surface-1)] p-4">
        <div>
          <h1 className="text-[15px] font-semibold text-[color:var(--text-primary)]">Road widths</h1>
          <p className="mt-1 text-[12px] text-[color:var(--text-muted)]">
            {totals.reviewed.toLocaleString()} of {totals.all.toLocaleString()} pieces reviewed ({totals.corrected.toLocaleString()} corrected). {totals.withValue.toLocaleString()} have a width from the run.
          </p>
        </div>

        {error && <div className="rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-[12px] text-red-400">{error}</div>}

        <section className="flex flex-col gap-2">
          <input className={input} placeholder="Search road name…" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="flex flex-wrap gap-1.5">
            {SOURCES.map((s) => (
              <button key={s.id} onClick={() => setSources(toggle(sources, s.id))} className={`${btn} !px-2 !py-1 ${sources.includes(s.id) ? "!border-[color:var(--orange-400)]/60" : "opacity-70"}`}>
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: s.color }} />
                {s.label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {STATUSES.map((s) => (
              <button key={s.id} onClick={() => setStatuses(toggle(statuses, s.id))} className={`${btn} !px-2 !py-1 ${statuses.includes(s.id) ? "!border-[color:var(--orange-400)]/60" : "opacity-70"}`}>
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: s.color }} />
                {s.label}
              </button>
            ))}
          </div>
          <select className={input} value="" onChange={(e) => e.target.value && setHighways(toggle(highways, e.target.value))}>
            <option value="">Road type{highways.length ? ` (${highways.length} chosen)` : " (all)"}</option>
            {highwayOptions.map((h) => (
              <option key={h} value={h}>{highways.includes(h) ? "✓ " : ""}{h}</option>
            ))}
          </select>
          {highways.length > 0 && (
            <button className="text-left text-[11px] text-[color:var(--orange-400)]" onClick={() => setHighways([])}>Clear road types: {highways.join(", ")}</button>
          )}
          <p className="text-[11px] text-[color:var(--text-muted)]">Filters change what is drawn. Line colour: green measured, amber estimated, grey no value, blue verified, purple corrected. Thicker = wider.</p>
        </section>

        {selected ? (
          <Editor key={selected.id} piece={selected} onSaved={(p, whole) => { patchLocal(p, whole); refreshSummary(); }} onError={setError} onClose={() => setSelectedId(null)} />
        ) : (
          <div className="rounded-lg border border-dashed border-[color:var(--border)] p-4 text-center text-[12px] text-[color:var(--text-muted)]">Click a road piece on the map to see and correct its width.</div>
        )}

        <section className="mt-auto flex flex-col gap-2 border-t border-[color:var(--border)] pt-3">
          <button className={btn} disabled={!visibleUnreviewedWithValue.length} onClick={verifyVisible}>
            Mark {visibleUnreviewedWithValue.length || ""} unreviewed pieces on screen as correct
          </button>
          <div className="flex gap-2">
            <button className={btn + " flex-1"} onClick={() => downloadExport("csv").catch((e) => setError(e.message))}>Export CSV</button>
            <button className={btn + " flex-1"} onClick={() => downloadExport("geojson").catch((e) => setError(e.message))}>Export GeoJSON</button>
          </div>
        </section>
      </aside>
    </div>
  );
}

function Editor({ piece, onSaved, onError, onClose }: { piece: RoadPiece; onSaved: (p: RoadPiece, whole: number) => void; onError: (m: string | null) => void; onClose: () => void }) {
  const [width, setWidth] = useState(piece.widthM?.toString() ?? "");
  const [lanes, setLanes] = useState(piece.lanes?.toString() ?? "");
  const [note, setNote] = useState(piece.note);
  const [whole, setWhole] = useState(false);
  const [busy, setBusy] = useState(false);

  async function run(fn: () => Promise<{ segment: RoadPiece }>, wholeFlag = false) {
    setBusy(true);
    onError(null);
    try {
      const r = await fn();
      onSaved(r.segment, wholeFlag ? 1 : 0);
    } catch (e) {
      onError(e instanceof Error ? e.message : "Save failed");
    } finally {
      setBusy(false);
    }
  }

  const w = width.trim() === "" ? null : Number(width);
  const l = lanes.trim() === "" ? null : Number(lanes);
  const invalid = (w !== null && !(w >= 1 && w <= 80)) || (l !== null && !(Number.isInteger(l) && l >= 0 && l <= 16));
  const body = (status: RoadStatus) => ({ widthM: w, lanes: l, status, note, wholeWay: whole });

  return (
    <section className="flex flex-col gap-3 rounded-lg border border-[color:var(--border)] bg-[color:var(--surface-2)] p-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="text-[13px] font-semibold text-[color:var(--text-primary)]">{piece.name || "(unnamed road)"}</div>
          <div className="text-[11px] text-[color:var(--text-muted)]">
            {piece.highway} · {piece.direction.replace("_", " ")} · {piece.id}
            {piece.osmWayId ? <> · <a className="underline" target="_blank" rel="noreferrer" href={`https://www.openstreetmap.org/way/${piece.osmWayId}`}>OSM way</a></> : null}
          </div>
        </div>
        <button className="text-[12px] text-[color:var(--text-muted)]" onClick={onClose}>✕</button>
      </div>

      <div className="rounded-md bg-[color:var(--surface-1)] px-2.5 py-2 text-[11px] text-[color:var(--text-secondary)]">
        Run result: <b>{piece.origWidthM != null ? `${piece.origWidthM} m` : "no width"}</b>, <b>{piece.origLanes != null ? `${piece.origLanes} lanes` : "no lanes"}</b> ({piece.source}
        {piece.source === "measured" ? `, ${piece.imagesUsed}/${piece.imagesTried} photos, ${piece.confidence} confidence` : ""}).
        {piece.status !== "unreviewed" && <> Now <b>{piece.status}</b>{piece.reviewedBy ? ` by ${piece.reviewedBy}` : ""}.</>}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <label className="text-[11px] text-[color:var(--text-muted)]">Width (m)
          <input className={input} inputMode="decimal" value={width} onChange={(e) => setWidth(e.target.value)} placeholder="e.g. 9.5" />
        </label>
        <label className="text-[11px] text-[color:var(--text-muted)]">Lanes (total)
          <input className={input} inputMode="numeric" value={lanes} onChange={(e) => setLanes(e.target.value)} placeholder="e.g. 2" />
        </label>
      </div>
      <label className="text-[11px] text-[color:var(--text-muted)]">Note
        <input className={input} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="optional" />
      </label>
      {piece.osmWayId && (
        <label className="flex items-center gap-2 text-[11px] text-[color:var(--text-secondary)]">
          <input type="checkbox" checked={whole} onChange={(e) => setWhole(e.target.checked)} />
          Apply to every piece of this OSM way
        </label>
      )}
      {invalid && <div className="text-[11px] text-red-400">Width must be 1–80 m and lanes a whole number 0–16.</div>}
      <div className="flex flex-wrap gap-2">
        <button className={primary} disabled={busy || invalid} onClick={() => run(() => saveRoad(piece.id, body("corrected")), whole)}>Save correction</button>
        <button className={btn} disabled={busy || invalid} onClick={() => run(() => saveRoad(piece.id, body("verified")), whole)}>It&apos;s right</button>
        <button className={btn} disabled={busy || piece.status === "unreviewed"} onClick={() => run(() => resetRoad(piece.id))}>Reset</button>
      </div>
    </section>
  );
}
