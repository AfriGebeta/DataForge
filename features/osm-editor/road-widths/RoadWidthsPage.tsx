"use client";

/* eslint-disable react-hooks/set-state-in-effect */

// Road widths — ~100 m road pieces with a width and lane count from the Mapillary road-width run.
// Green = measured from photos, amber = estimated from neighbouring pieces, grey = no value yet.
// Click a piece, fix the width/lanes (or confirm it), and it turns purple (corrected) or blue (verified).

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type L from "leaflet";
import { fetchUsers } from "@/features/system/users/api";
import type { AdminUser } from "@/features/system/users/types";
import { fetchCurrentAdmin } from "@/features/verification/verification-queue/api";
import { GOOGLE_IMAGERY, IMAGERY } from "../lib/imagery";
import { formatMapParam } from "../lib/location";
import {
  assignRoads, correctMany, downloadExport, fetchSummary, listRoads, resetRoad, saveRoad, unassignRoads,
  type Mapped, type MappedCounts, type RoadPiece, type RoadStatus, type Selection, type SummaryCount, type WorkRow,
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

const MAPPED: { id: Mapped; label: string; color: string; title: string }[] = [
  { id: "yes", label: "Mapped to Forge", color: "#14b8a6", title: "The road on the Forge map already has a width" },
  { id: "no", label: "Not mapped", color: "#ef4444", title: "The road on the Forge map has no width, or the road is gone" },
];

const nameOf = (u: AdminUser) => u.fullName || u.email;

/** Link that opens the map editor on a spot and loads the roads there. */
function editorHref(lat: number, lon: number, zoom = 18) {
  return `/osm-editor?load=1#map=${formatMapParam(zoom, lat, lon)}`;
}

function middle(coords: [number, number][]): { lat: number; lon: number } {
  const c = coords[Math.floor(coords.length / 2)] ?? [0, 0];
  return { lat: c[1], lon: c[0] };
}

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
  const [mapped, setMapped] = useState<Mapped>("");
  const [mappedCounts, setMappedCounts] = useState<MappedCounts | null>(null);
  const [me, setMe] = useState<{ id?: string; admin: boolean } | null>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [work, setWork] = useState<WorkRow[]>([]);
  const [assigned, setAssigned] = useState("");
  const [workers, setWorkers] = useState<string[]>([]);
  const [onlyUnassigned, setOnlyUnassigned] = useState(true);
  const [onlyOnScreen, setOnlyOnScreen] = useState(false);
  const [poolSize, setPoolSize] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [qDebounced, setQDebounced] = useState("");
  const [view, setView] = useState<{ bbox: [number, number, number, number]; zoom: number } | null>(null);
  const [fitToken, setFitToken] = useState(0);
  // Click picks one road; Shift-click adds or removes roads from a group so they can be edited together.
  const [picked, setPicked] = useState<string[]>([]);
  const selectedId = picked.length === 1 ? picked[0] : null;
  const setSelectedId = (id: string | null) => setPicked(id ? [id] : []);
  const pickedSet = useMemo(() => new Set(picked), [picked]);
  // The pieces in the group, kept here so a group can include roads that have since left the screen.
  const [pool, setPool] = useState<Record<string, RoadPiece>>({});
  async function selectStreet(name: string, onlyTodo: boolean) {
    setError(null);
    try {
      const r = await listRoads({ q: name, assigned, limit: MAX_LOADED });
      const hit = (r.data ?? []).filter((p) => p.name === name && (!onlyTodo || p.status !== "corrected"));
      if (hit.length === 0) {
        setError(onlyTodo ? `No roads named “${name}” are left to correct.` : `No roads named “${name}” found.`);
        return;
      }
      setPool((cur) => ({ ...cur, ...Object.fromEntries(hit.map((p) => [p.id, p])) }));
      setQ(name); // show the whole street on the map
      setPicked(hit.map((p) => p.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load that street");
    }
  }
  function onPick(id: string, additive: boolean) {
    const piece = roads.find((r) => r.id === id);
    if (piece) setPool((cur) => ({ ...cur, [id]: piece }));
    setPicked((cur) => (additive ? (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]) : [id]));
  }
  const [basemap, setBasemap] = useState("osm");
  useEffect(() => {
    const saved = window.localStorage.getItem(BASEMAP_KEY);
    if (saved && ALL_BASEMAPS.some((b) => b.id === saved)) setBasemap(saved);
  }, []);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const [reload, setReload] = useState(0);

  const selected = useMemo(() => roads.find((r) => r.id === selectedId) ?? null, [roads, selectedId]);

  const refreshSummary = useCallback(() => {
    void fetchSummary()
      .then((s) => {
        setCounts(s.counts ?? []);
        setHighwayOptions(s.highways ?? []);
        setWork(s.work ?? []);
        setMappedCounts(s.mapped ?? null);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Could not load summary"));
  }, []);
  useEffect(refreshSummary, [refreshSummary]);

  useEffect(() => {
    void fetchCurrentAdmin()
      .then((m) => {
        const admin = m?.permissionLevel === "ADMIN";
        setMe({ id: m?.adminId, admin });
        // People who are not admins start on their own section.
        if (!admin && m?.adminId) setAssigned("me");
      })
      .catch(() => setMe({ admin: false }));
  }, []);
  useEffect(() => {
    if (!me?.admin) return;
    void fetchUsers({ pageSize: 100 })
      .then((r) => setUsers(r.data.filter((u) => u.isActive && (u.role === "ADMIN" || u.role === "DATA_VALIDATOR" || u.role === "DATA_EDITOR"))))
      .catch(() => {});
  }, [me?.admin]);

  useEffect(() => {
    const t = setTimeout(() => setQDebounced(q.trim()), 350);
    return () => clearTimeout(t);
  }, [q]);

  const onView = useCallback((b: L.LatLngBounds, zoom: number) => {
    setView({ bbox: [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()], zoom });
  }, []);

  // A name search ignores the map view and jumps to the results.
  // Someone's own section is shown whole, wherever it is, and the map flies to it.
  const mySection = assigned !== "" && assigned !== "unassigned";
  const searching = qDebounced !== "" || mySection;
  const viewKey = view ? view.bbox.map((n) => n.toFixed(5)).join(",") : "";
  useEffect(() => {
    if (!me) return;
    if (!view && !searching) return;
    abort.current?.abort();
    const ac = new AbortController();
    abort.current = ac;
    setLoading(true);
    listRoads({ bbox: searching ? undefined : view?.bbox, sources, statuses, highways, mapped, q: qDebounced, assigned, limit: MAX_LOADED }, ac.signal)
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
  }, [viewKey, searching, sources, statuses, highways, mapped, qDebounced, assigned, me, reload]);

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

  // What "hand out" would cover: the filters on the left, optionally only the part of the map on screen.
  const selection = useMemo<Selection>(
    () => ({ source: sources, status: statuses, highway: highways, mapped, q: qDebounced || undefined, bbox: onlyOnScreen ? view?.bbox : undefined }),
    [sources, statuses, highways, mapped, qDebounced, onlyOnScreen, view],
  );
  const hasScope = sources.length + statuses.length + highways.length > 0 || !!mapped || !!qDebounced || (onlyOnScreen && !!view);
  useEffect(() => {
    if (!me?.admin || !hasScope) {
      setPoolSize(null);
      return;
    }
    const ac = new AbortController();
    const t = setTimeout(() => {
      listRoads({ bbox: selection.bbox, sources, statuses, highways, mapped, q: qDebounced, assigned: onlyUnassigned ? "unassigned" : "", limit: 1 }, ac.signal)
        .then((r) => setPoolSize(r.total ?? 0))
        .catch(() => {});
    }, 300);
    return () => {
      clearTimeout(t);
      ac.abort();
    };
  }, [me?.admin, hasScope, selection, sources, statuses, highways, mapped, qDebounced, onlyUnassigned]);

  async function handOut() {
    setBusy(true);
    setMsg(null);
    try {
      const r = await assignRoads(selection, workers, onlyUnassigned);
      setMsg(`Handed out ${r.total.toLocaleString()} pieces to ${Object.keys(r.perWorker).length} people`);
      refreshSummary();
      setReload((n) => n + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not hand out the roads");
    } finally {
      setBusy(false);
    }
  }

  async function takeBack() {
    if (!window.confirm("Take the matching pieces back from whoever has them? Their corrections stay.")) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await unassignRoads(selection);
      setMsg(`Took back ${r.unassigned.toLocaleString()} pieces`);
      refreshSummary();
      setReload((n) => n + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not take them back");
    } finally {
      setBusy(false);
    }
  }

  const mine = work.find((w) => w.workerId === me?.id);
  return (
    <div className="flex h-[calc(100vh-4rem)] min-h-[520px] w-full overflow-hidden">
      <div className="relative min-w-0 flex-1">
        <RoadWidthsMap roads={roads} selectedIds={pickedSet} onSelect={onPick} onView={onView} fitToken={fitToken} basemap={basemap} />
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
          <div className="flex flex-wrap gap-1.5">
            {MAPPED.map((m) => (
              <button key={m.id} title={m.title} aria-pressed={mapped === m.id} onClick={() => setMapped(mapped === m.id ? "" : m.id)} className={`${btn} !px-2 !py-1 ${mapped === m.id ? "!border-[color:var(--orange-400)]/60" : "opacity-70"}`}>
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: m.color }} />
                {m.label}
                {mappedCounts && <b>{(m.id === "yes" ? mappedCounts.yesPieces : mappedCounts.noPieces).toLocaleString()}</b>}
              </button>
            ))}
          </div>
          {mappedCounts && (
            <p className="text-[11px] text-[color:var(--text-muted)]">
              All areas: {mappedCounts.yesRoads.toLocaleString()} roads mapped, <b>{mappedCounts.noRoads.toLocaleString()} roads remaining</b> ({mappedCounts.noPieces.toLocaleString()} pieces).
            </p>
          )}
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

        <section className="flex flex-col gap-2 rounded-lg border border-[color:var(--border)] p-3">
          <div className="text-[12px] font-semibold text-[color:var(--text-primary)]">Whose roads</div>
          <select className={input} value={assigned} onChange={(e) => setAssigned(e.target.value)}>
            <option value="">Everyone&apos;s</option>
            {me?.id ? <option value="me">My section</option> : null}
            <option value="unassigned">Not handed out yet</option>
            {me?.admin ? users.filter((u) => u.id !== me.id).map((u) => <option key={u.id} value={u.id}>{nameOf(u)}</option>) : null}
          </select>
          {mine ? (
            <div className="text-[11px] text-[color:var(--text-secondary)]">
              My section: <b>{mine.done.toLocaleString()}</b> of <b>{mine.total.toLocaleString()}</b> done
              <div className="mt-1 h-1.5 overflow-hidden rounded bg-[color:var(--surface-3)]">
                <div className="h-full bg-[color:var(--orange-400)]" style={{ width: `${Math.round((mine.done / Math.max(1, mine.total)) * 100)}%` }} />
              </div>
            </div>
          ) : (
            <div className="text-[11px] text-[color:var(--text-muted)]">Nothing has been handed out to you yet.</div>
          )}
          {view ? (
            <a className={btn} href={editorHref((view.bbox[1] + view.bbox[3]) / 2, (view.bbox[0] + view.bbox[2]) / 2, Math.min(18, Math.max(16, view.zoom)))}>
              Edit this area in the map editor
            </a>
          ) : null}
        </section>

        {me?.admin ? (
          <details open className="rounded-lg border border-[color:var(--border)] p-3">
            <summary className="cursor-pointer text-[12px] font-semibold text-[color:var(--text-primary)]">Split between people (admin)</summary>
            <div className="mt-3 flex flex-col gap-2 text-[12px]">
              <div className="text-[color:var(--text-muted)]">
                Pick a filter above (for example “No value” or “Estimated”), then pick people. The pieces are cut into west→east strips so each person gets one compact area.
              </div>
              <div className="flex flex-wrap gap-x-3 gap-y-1">
                {users.map((u) => (
                  <label key={u.id} className="flex items-center gap-1.5">
                    <input type="checkbox" checked={workers.includes(u.id)} onChange={() => setWorkers(toggle(workers, u.id))} />
                    {nameOf(u)}
                  </label>
                ))}
              </div>
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={onlyUnassigned} onChange={() => setOnlyUnassigned(!onlyUnassigned)} />
                Keep what is already handed out
              </label>
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={onlyOnScreen} onChange={() => setOnlyOnScreen(!onlyOnScreen)} />
                Only the area on screen
              </label>
              <div className="text-[color:var(--text-muted)]">
                {!hasScope
                  ? "Choose at least one filter (or “only the area on screen”)."
                  : poolSize == null
                    ? "Counting…"
                    : workers.length
                      ? `${poolSize.toLocaleString()} pieces ÷ ${workers.length} people ≈ ${Math.ceil(poolSize / workers.length).toLocaleString()} each`
                      : `${poolSize.toLocaleString()} pieces match. Pick at least one person.`}
              </div>
              <div className="flex gap-2">
                <button className={primary} disabled={busy || !hasScope || !workers.length || !poolSize} onClick={handOut}>Split evenly</button>
                <button className={btn} disabled={busy || !hasScope} onClick={takeBack}>Take back</button>
              </div>
              {msg ? <div className="text-[color:var(--text-secondary)]">{msg}</div> : null}
              <div className="grid grid-cols-1 gap-1.5">
                {work.map((w) => (
                  <button key={w.workerId ?? "none"} className="rounded-md border border-[color:var(--border)] px-2 py-1.5 text-left hover:bg-[color:var(--surface-2)]" onClick={() => setAssigned(w.workerId ?? "unassigned")}>
                    <div className="font-semibold">{w.workerName ?? "Not handed out"}</div>
                    <div className="text-[color:var(--text-muted)]">{w.done.toLocaleString()} done · {(w.total - w.done).toLocaleString()} to do</div>
                  </button>
                ))}
              </div>
            </div>
          </details>
        ) : null}

        {picked.length > 1 ? (
          <MultiEditor
            key="multi"
            pieces={picked.map((id) => pool[id]).filter((p): p is RoadPiece => !!p)}
            onSelectStreet={selectStreet}
            onApplied={(ids, v) => {
              const set = new Set(ids);
              setRoads((rs) => rs.map((r) => (set.has(r.id) ? { ...r, widthM: v.widthM ?? r.widthM, lanes: v.lanes ?? r.lanes, status: "corrected", note: v.note.trim() || r.note } : r)));
              refreshSummary();
              setPicked([]);
            }}
            onError={setError}
            onClear={() => setPicked([])}
          />
        ) : selected ? (
          <Editor key={selected.id} piece={selected} onSelectStreet={selectStreet} onSaved={(p, whole) => { patchLocal(p, whole); refreshSummary(); }} onError={setError} onClose={() => setSelectedId(null)} />
        ) : (
          <div className="rounded-lg border border-dashed border-[color:var(--border)] p-4 text-center text-[12px] text-[color:var(--text-muted)]">Click a road piece on the map to see and correct its width. Hold Shift and click more roads to set a width and lanes for all of them at once.</div>
        )}

        <section className="mt-auto flex flex-col gap-2 border-t border-[color:var(--border)] pt-3">
          <div className="flex gap-2">
            <button className={btn + " flex-1"} onClick={() => downloadExport("csv").catch((e) => setError(e.message))}>Export CSV</button>
            <button className={btn + " flex-1"} onClick={() => downloadExport("geojson").catch((e) => setError(e.message))}>Export GeoJSON</button>
          </div>
        </section>
      </aside>
    </div>
  );
}

function StreetSelect({ names, onSelect }: { names: string[]; onSelect: (name: string, onlyTodo: boolean) => void | Promise<void> }) {
  const [onlyTodo, setOnlyTodo] = useState(true);
  const list = names.filter(Boolean).slice(0, 3);
  if (list.length === 0) return null;
  return (
    <div className="flex flex-col gap-1.5 rounded-md bg-[color:var(--surface-1)] px-2.5 py-2">
      {list.map((n) => (
        <button key={n} className={btn + " truncate text-left"} onClick={() => void onSelect(n, onlyTodo)}>Select all roads named “{n}”</button>
      ))}
      <label className="flex items-center gap-2 text-[11px] text-[color:var(--text-secondary)]">
        <input type="checkbox" checked={onlyTodo} onChange={(e) => setOnlyTodo(e.target.checked)} />
        Only ones not corrected yet
      </label>
    </div>
  );
}

function MultiEditor({ pieces, onSelectStreet, onApplied, onError, onClear }: {
  pieces: RoadPiece[];
  onSelectStreet: (name: string, onlyTodo: boolean) => void | Promise<void>;
  onApplied: (ids: string[], v: { widthM: number | null; lanes: number | null; note: string }) => void;
  onError: (m: string | null) => void;
  onClear: () => void;
}) {
  const [width, setWidth] = useState("");
  const [lanes, setLanes] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const w = width.trim() === "" ? null : Number(width);
  const l = lanes.trim() === "" ? null : Number(lanes);
  const invalid = (w !== null && !(w >= 1 && w <= 80)) || (l !== null && !(Number.isInteger(l) && l >= 0 && l <= 16));
  const empty = w === null && l === null;
  const names = Array.from(new Set(pieces.map((p) => p.name || p.highway))).slice(0, 4);

  async function apply() {
    setBusy(true);
    onError(null);
    try {
      const ids = pieces.map((p) => p.id);
      await correctMany(ids, { widthM: w, lanes: l, note });
      onApplied(ids, { widthM: w, lanes: l, note });
    } catch (e) {
      onError(e instanceof Error ? e.message : "Save failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="flex flex-col gap-3 rounded-lg border border-[color:var(--border)] bg-[color:var(--surface-2)] p-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="text-[13px] font-semibold text-[color:var(--text-primary)]">{pieces.length} roads selected</div>
          <div className="text-[11px] text-[color:var(--text-muted)]">{names.join(", ")}{pieces.length > 1 && new Set(pieces.map((p) => p.name || p.highway)).size > 4 ? ", …" : ""}</div>
        </div>
        <button className="text-[12px] text-[color:var(--text-muted)]" onClick={onClear}>✕</button>
      </div>
      <div className="text-[11px] text-[color:var(--text-muted)]">Shift-click a road to add or remove it. Leave a box empty to keep each road&apos;s own value.</div>
      <StreetSelect names={names} onSelect={onSelectStreet} />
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
      {invalid && <div className="text-[11px] text-red-400">Width must be 1–80 m and lanes a whole number 0–16.</div>}
      <div className="flex flex-wrap gap-2">
        <button className={primary} disabled={busy || invalid || empty} onClick={apply}>Apply to {pieces.length} roads</button>
        <button className={btn} disabled={busy} onClick={onClear}>Clear selection</button>
      </div>
    </section>
  );
}

function Editor({ piece, onSelectStreet, onSaved, onError, onClose }: { piece: RoadPiece; onSelectStreet: (name: string, onlyTodo: boolean) => void | Promise<void>; onSaved: (p: RoadPiece, whole: number) => void; onError: (m: string | null) => void; onClose: () => void }) {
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
            {piece.assignedToName ? <> · for <b>{piece.assignedToName}</b></> : null}
            {piece.coords.length ? <> · <a className="underline" href={editorHref(middle(piece.coords).lat, middle(piece.coords).lon, 19)}>Open in map editor</a></> : null}
          </div>
        </div>
        <button className="text-[12px] text-[color:var(--text-muted)]" onClick={onClose}>✕</button>
      </div>

      <div className="rounded-md bg-[color:var(--surface-1)] px-2.5 py-2 text-[11px] text-[color:var(--text-secondary)]">
        Run result: <b>{piece.origWidthM != null ? `${piece.origWidthM} m` : "no width"}</b>, <b>{piece.origLanes != null ? `${piece.origLanes} lanes` : "no lanes"}</b> ({piece.source}
        {piece.source === "measured" ? `, ${piece.imagesUsed}/${piece.imagesTried} photos, ${piece.confidence} confidence` : ""}).
        {piece.status !== "unreviewed" && <> Now <b>{piece.status}</b>{piece.reviewedBy ? ` by ${piece.reviewedBy}` : ""}.</>}
        {piece.mapWidth !== undefined && (
          <div>Forge map: <b>{piece.mapWidth ? `${piece.mapWidth} m` : "no width"}</b>, <b>{piece.mapLanes ? `${piece.mapLanes} lanes` : "no lanes"}</b>.</div>
        )}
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
      {piece.name ? <StreetSelect names={[piece.name]} onSelect={onSelectStreet} /> : null}
      {invalid && <div className="text-[11px] text-red-400">Width must be 1–80 m and lanes a whole number 0–16.</div>}
      <div className="flex flex-wrap gap-2">
        <button className={primary} disabled={busy || invalid} onClick={() => run(() => saveRoad(piece.id, body("corrected")), whole)}>Save correction</button>
        <button className={btn} disabled={busy || invalid} onClick={() => run(() => saveRoad(piece.id, body("verified")), whole)}>It&apos;s right</button>
        <button className={btn} disabled={busy || piece.status === "unreviewed"} onClick={() => run(() => resetRoad(piece.id))}>Reset</button>
      </div>
    </section>
  );
}
