"use client";

/* eslint-disable react-hooks/set-state-in-effect */

// 3D Models — the landmark models on the 3D map. Add a .glb and click where it stands, or bring in a
// whole folder from the designer (glb/ + manifest.json). The page centres each model on its plot,
// compresses it and draws its ground outline (the plain 3D buildings under it are hidden on the map).
// New models are drafts until someone puts them live; live models reach tiles.gebeta.app within a
// minute or two (the tile server copies PlaceForge's list).

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { GOOGLE_IMAGERY, IMAGERY } from "@/features/osm-editor/lib/imagery";
import {
  createModel, fetchFile, listModels, patchModel, replaceFile, setStatus,
  type Model3D, type ModelMeta, type ModelStatus,
} from "./api";
import { drawnFootprints, footprintsOf, freeId, outlineOf, slug, titleCase } from "./lib/geo";
import { importRow, plan, readFolder, type PlanRow, type Source } from "./lib/importer";
import { prepare, type Prepared, type Ring } from "./lib/prepare";
import { STATUS_COLOR } from "./colors";
import type { MapModel } from "./ModelsMap";

const ModelsMap = dynamic(() => import("./ModelsMap"), {
  ssr: false,
  loading: () => <div className="flex h-full w-full items-center justify-center text-[12px] text-[color:var(--text-muted)]">Loading map…</div>,
});
const ModelViewer = dynamic(() => import("./ModelViewer"), { ssr: false });

const ALL_BASEMAPS = [...IMAGERY, ...GOOGLE_IMAGERY];
const BASEMAP_KEY = "3d-models:basemap";

const input =
  "w-full rounded-md border border-[color:var(--border)] bg-[color:var(--surface-1)] px-2.5 py-1.5 text-[12px] text-[color:var(--text-primary)] outline-none focus:border-[color:var(--orange-400)]/50";
const btn =
  "inline-flex items-center justify-center gap-1.5 rounded-lg border border-[color:var(--border)] bg-[color:var(--surface-2)] px-3 py-1.5 text-[12px] font-medium text-[color:var(--text-primary)] transition hover:bg-[color:var(--surface-3)] disabled:opacity-40";
const primary = btn + " !border-[color:var(--orange-400)]/30 !bg-[color:var(--orange-500)]/15 !text-[color:var(--orange-400)]";
const danger = btn + " !text-red-400";
const label = "mb-1 block text-[10px] font-semibold uppercase tracking-wide text-[color:var(--text-muted)]";

const STATUS_LABEL: Record<ModelStatus, string> = { live: "On the map", draft: "Draft", removed: "Removed" };

/** The fields a person edits; numbers as text while typing. */
interface Form {
  id: string;
  name: string;
  lng: number | null;
  lat: number | null;
  bearing: number;
  scale: number;
  altitude: number;
  facing: number | null;
  replaceBuilding: boolean;
  note: string;
}

interface Editing {
  /** null = a new model, not saved yet */
  model: Model3D | null;
  form: Form;
  /** Outline in metres; for imported models without one it is made from their footprints on the first move. */
  outline: Ring[] | null;
  outlineChanged: boolean;
  prepared: Prepared | null;
  glb: ArrayBuffer | Uint8Array | null;
}

function formOf(m: Model3D): Form {
  return { id: m.id, name: m.name, lng: m.lng, lat: m.lat, bearing: m.bearing, scale: m.scale, altitude: m.altitude,
    facing: m.facing, replaceBuilding: m.replaceBuilding, note: m.note };
}

function kb(n: number) {
  return n >= 1 << 20 ? `${(n / (1 << 20)).toFixed(1)} MB` : `${Math.round(n / 1024)} KB`;
}

function Num({ value, onChange, step = 1, min, max, placeholder }: { value: number | null; onChange: (v: number | null) => void; step?: number; min?: number; max?: number; placeholder?: string }) {
  const [text, setText] = useState(value == null ? "" : String(value));
  useEffect(() => {
    if (Number(text) !== value || (value == null && text !== "")) setText(value == null ? "" : String(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <input className={input} inputMode="decimal" value={text} step={step} min={min} max={max} placeholder={placeholder}
      onChange={(e) => {
        setText(e.target.value);
        const v = e.target.value.trim() === "" ? null : Number(e.target.value);
        if (v === null || Number.isFinite(v)) onChange(v);
      }} />
  );
}

export default function Models3DPage() {
  const [models, setModels] = useState<Model3D[]>([]);
  const [canPublish, setCanPublish] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [show, setShow] = useState<"all" | ModelStatus>("all");
  const [basemap, setBasemap] = useState("esri-satellite");
  const [editing, setEditing] = useState<Editing | null>(null);
  const [placing, setPlacing] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [fly, setFly] = useState<{ to: { lng: number; lat: number; rings?: Ring[] } | null; token: number }>({ to: null, token: 0 });
  const [importing, setImporting] = useState<{ source: Source; rows: PlanRow[]; status: ModelStatus; done: Record<string, string>; running: boolean } | null>(null);
  const [confirmAll, setConfirmAll] = useState(false);
  const addInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const replaceInput = useRef<HTMLInputElement>(null);
  const stopImport = useRef(false);

  const reload = useCallback(async () => {
    try {
      const r = await listModels();
      setModels(r.data);
      setCanPublish(r.canPublish);
      setLoadError(null);
      return r.data;
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : String(e));
      return null;
    }
  }, []);

  useEffect(() => {
    reload();
    const saved = typeof localStorage !== "undefined" ? localStorage.getItem(BASEMAP_KEY) : null;
    if (saved) setBasemap(saved);
  }, [reload]);

  const counts = useMemo(() => {
    const c = { live: 0, draft: 0, removed: 0 } as Record<ModelStatus, number>;
    for (const m of models) c[m.status]++;
    return c;
  }, [models]);

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return models.filter((m) => (show === "all" ? m.status !== "removed" : m.status === show) &&
      (!s || m.id.includes(s) || m.name.toLowerCase().includes(s) || m.sourceName.toLowerCase().includes(s)));
  }, [models, q, show]);

  const mapModels: MapModel[] = useMemo(
    () => models.filter((m) => m.status !== "removed" || show === "removed").map((m) => ({ id: m.id, name: m.name, status: m.status, lng: m.lng, lat: m.lat, rings: drawnFootprints(m) })),
    [models, show],
  );

  // where the model being edited would stand
  const editRings = useMemo(() => {
    if (!editing || editing.form.lng == null || editing.form.lat == null) return null;
    const { form } = editing;
    if (editing.outline) return footprintsOf(editing.outline, form.lng!, form.lat!, form.bearing, form.scale);
    return editing.model?.footprints ?? [];
  }, [editing]);

  const say = (kind: "ok" | "error", text: string) => setMessage({ kind, text });

  // ---- choosing / editing ----

  const select = useCallback(async (id: string) => {
    const m = models.find((x) => x.id === id);
    if (!m) return;
    setImporting(null);
    setPlacing(false);
    setMessage(null);
    setEditing({ model: m, form: formOf(m), outline: m.outline, outlineChanged: false, prepared: null, glb: null });
    setFly({ to: { lng: m.lng, lat: m.lat, rings: drawnFootprints(m) }, token: Date.now() });
    try {
      const glb = await fetchFile(m.id);
      setEditing((e) => (e && e.model?.id === id ? { ...e, glb } : e));
    } catch (err) {
      say("error", err instanceof Error ? err.message : String(err));
    }
  }, [models]);

  /** Change the form; a model imported with footprints only gets an outline the first time it moves or turns. */
  const update = (patch: Partial<Form>) => {
    setEditing((e) => {
      if (!e) return e;
      const moves = ["lng", "lat", "bearing", "scale"].some((k) => k in patch);
      let { outline, outlineChanged } = e;
      if (moves && !outline && e.model?.footprints?.length) {
        const m = e.model;
        outline = outlineOf(m.footprints!, m.lng, m.lat, m.bearing, m.scale);
        outlineChanged = true;
      }
      return { ...e, outline, outlineChanged, form: { ...e.form, ...patch } };
    });
  };

  const dirty = useMemo(() => {
    if (!editing?.model) return !!editing;
    const a = formOf(editing.model), b = editing.form;
    return editing.outlineChanged || (Object.keys(a) as (keyof Form)[]).some((k) => a[k] !== b[k]);
  }, [editing]);

  const metaOf = (e: Editing): ModelMeta => {
    const f = e.form;
    const meta: ModelMeta = {
      name: f.name.trim(), lng: f.lng!, lat: f.lat!, bearing: f.bearing, scale: f.scale, altitude: f.altitude,
      facing: f.facing, replaceBuilding: f.replaceBuilding, note: f.note,
    };
    if (e.outlineChanged) {
      meta.outline = e.outline;
      meta.footprints = null;
    }
    return meta;
  };

  const save = async (status?: ModelStatus) => {
    if (!editing) return;
    const { form } = editing;
    if (form.lng == null || form.lat == null) return say("error", "Click on the map where the model stands first.");
    setBusy("Saving…");
    try {
      let saved: Model3D;
      if (!editing.model) {
        const p = editing.prepared!;
        saved = await createModel({ ...metaOf(editing), id: form.id, outline: p.outline, height: p.height, sizeM: p.sizeM, status: status ?? "draft" }, p.glb);
      } else {
        saved = await patchModel(editing.model.id, metaOf(editing));
        if (status && status !== saved.status) {
          await setStatus([saved.id], status);
          saved = { ...saved, status };
        }
      }
      const list = await reload();
      const fresh = list?.find((m) => m.id === saved.id) ?? saved;
      setEditing((e) => (e ? { ...e, model: fresh, form: formOf(fresh), outline: fresh.outline, outlineChanged: false, prepared: null } : e));
      setPlacing(false);
      say("ok", fresh.status === "live" ? `${fresh.name || fresh.id} is saved and on the map (tiles.gebeta.app picks it up within a few minutes).` : `${fresh.name || fresh.id} is saved as a draft.`);
    } catch (err) {
      say("error", err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const changeStatus = async (ids: string[], status: ModelStatus, done: string) => {
    setBusy("Saving…");
    try {
      await setStatus(ids, status);
      const list = await reload();
      setEditing((e) => {
        const fresh = e?.model && list?.find((m) => m.id === e.model!.id);
        return e && fresh ? { ...e, model: fresh, form: dirty ? e.form : formOf(fresh) } : e;
      });
      say("ok", done);
    } catch (err) {
      say("error", err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
      setConfirmAll(false);
    }
  };

  // ---- adding one model ----

  const addFile = async (file: File) => {
    setImporting(null);
    setMessage(null);
    setBusy(`Getting ${file.name} ready…`);
    try {
      const p = await prepare(new Uint8Array(await file.arrayBuffer()));
      const name = titleCase(file.name.replace(/\.glb$/i, "").replace(/-v\d+$/, ""));
      const id = freeId(slug(name), new Set(models.map((m) => m.id)));
      setEditing({
        model: null, prepared: p, glb: p.glb, outline: p.outline, outlineChanged: true,
        form: { id, name, lng: null, lat: null, bearing: 0, scale: 1, altitude: 0, facing: null, replaceBuilding: true, note: "" },
      });
      setPlacing(true);
      say("ok", `Ready: ${kb(p.bytesIn)} → ${kb(p.glb.byteLength)}, ${p.sizeM[0]} × ${p.sizeM[2]} m, ${p.height} m tall${p.dropped ? `, ${p.dropped} stray part(s) dropped` : ""}. Now click on the map where it stands.`);
    } catch (err) {
      say("error", `${file.name}: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(null);
    }
  };

  const replaceWith = async (file: File) => {
    const m = editing?.model;
    if (!m) return;
    setBusy(`Getting ${file.name} ready…`);
    try {
      const p = await prepare(new Uint8Array(await file.arrayBuffer()));
      const saved = await replaceFile(m.id, p.glb, { outline: p.outline, height: p.height, sizeM: p.sizeM, footprints: null });
      await reload();
      setEditing({ model: saved, form: formOf(saved), outline: saved.outline, outlineChanged: false, prepared: null, glb: p.glb });
      say("ok", `${saved.fileName} is saved (${kb(p.glb.byteLength)}).${saved.status === "live" ? " The map shows it within a few minutes." : ""}`);
    } catch (err) {
      say("error", err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  // ---- bringing in a folder ----

  const openFolder = async (files: FileList) => {
    setEditing(null);
    setPlacing(false);
    setMessage(null);
    try {
      const source = await readFolder(files);
      const rows = plan(source, models);
      setImporting({ source, rows, status: "draft", done: {}, running: false });
      const pts = rows.filter((r) => r.lngLat).map((r) => [r.lngLat!] as Ring);
      if (pts.length) setFly({ to: { lng: pts[0][0][0], lat: pts[0][0][1], rings: [pts.map((p) => p[0])] }, token: Date.now() });
    } catch (err) {
      say("error", err instanceof Error ? err.message : String(err));
    }
  };

  const runImport = async () => {
    if (!importing) return;
    stopImport.current = false;
    setImporting({ ...importing, running: true });
    const todo = importing.rows.filter((r) => r.include && !importing.done[r.key]?.startsWith("✓"));
    let added = 0, updated = 0, failed = 0;
    for (const row of todo) {
      if (stopImport.current) break;
      setImporting((s) => (s ? { ...s, done: { ...s.done, [row.key]: "…" } } : s));
      let result: string;
      try {
        const m = await importRow(row, importing.source, importing.status);
        result = `✓ ${row.replaces ? "new version of " + m.id : m.id}`;
        if (row.replaces) updated++;
        else added++;
      } catch (err) {
        result = `✗ ${err instanceof Error ? err.message : String(err)}`;
        failed++;
      }
      setImporting((s) => (s ? { ...s, done: { ...s.done, [row.key]: result } } : s));
    }
    await reload();
    setImporting((s) => (s ? { ...s, running: false } : s));
    const parts = [added && `${added} new`, updated && `${updated} updated (they keep their status)`, failed && `${failed} failed (see the list)`].filter(Boolean);
    say(failed ? "error" : "ok", `${parts.join(", ") || "Nothing brought in"}.${importing.status === "draft" && added ? " New ones are drafts: check them on the map, then put them live." : ""}`);
  };

  // ---- layout ----

  const sel = editing?.model;
  const f = editing?.form;
  return (
    <div className="relative flex h-[calc(100vh-4rem)] min-h-[520px] w-full overflow-hidden">
      {/* list */}
      <aside className="flex w-72 shrink-0 flex-col border-r border-[color:var(--border)] bg-[color:var(--surface-1)]">
        <div className="space-y-2 border-b border-[color:var(--border)] p-3">
          <div className="flex items-center justify-between">
            <h1 className="text-[14px] font-semibold text-[color:var(--text-primary)]">3D Models</h1>
            <span className="text-[11px] text-[color:var(--text-muted)]">{counts.live} live · {counts.draft} drafts</span>
          </div>
          <div className="flex gap-1.5">
            <button className={primary + " flex-1"} onClick={() => addInput.current?.click()} disabled={!!busy}>
              <i className="ti ti-plus" /> Add model
            </button>
            <button className={btn + " flex-1"} onClick={() => folderInput.current?.click()} disabled={!!busy}>
              <i className="ti ti-folder-up" /> Import folder
            </button>
          </div>
          <input ref={addInput} type="file" accept=".glb,model/gltf-binary" hidden onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) addFile(file); }} />
          <input ref={folderInput} type="file" hidden multiple
            {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
            onChange={(e) => { const files = e.target.files; if (files?.length) openFolder(files); e.target.value = ""; }} />
          <input className={input} placeholder="Search name or id" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="flex flex-wrap gap-1">
            {(["all", "live", "draft", "removed"] as const).map((s) => (
              <button key={s} onClick={() => setShow(s)}
                className={`rounded-full border px-2 py-0.5 text-[11px] ${show === s ? "border-[color:var(--orange-400)]/50 text-[color:var(--orange-400)]" : "border-[color:var(--border)] text-[color:var(--text-muted)]"}`}>
                {s === "all" ? "All" : STATUS_LABEL[s]} {s !== "all" && `(${counts[s]})`}
              </button>
            ))}
          </div>
          {canPublish && counts.draft > 0 && (
            confirmAll ? (
              <div className="flex gap-1.5">
                <button className={primary + " flex-1"} disabled={!!busy}
                  onClick={() => changeStatus(models.filter((m) => m.status === "draft").map((m) => m.id), "live", `${counts.draft} drafts are on the map now.`)}>
                  Yes, put {counts.draft} live
                </button>
                <button className={btn} onClick={() => setConfirmAll(false)}>Cancel</button>
              </div>
            ) : (
              <button className={btn + " w-full"} onClick={() => setConfirmAll(true)} disabled={!!busy}>
                <i className="ti ti-world-upload" /> Put all {counts.draft} drafts live…
              </button>
            )
          )}
        </div>
        <div className="flex-1 overflow-y-auto">
          {loadError && <p className="p-3 text-[12px] text-red-400">{loadError}</p>}
          {shown.map((m) => (
            <button key={m.id} onClick={() => select(m.id)}
              className={`flex w-full items-center gap-2 border-b border-[color:var(--border)] px-3 py-2 text-left hover:bg-[color:var(--surface-2)] ${sel?.id === m.id ? "bg-[color:var(--surface-2)]" : ""}`}>
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: STATUS_COLOR[m.status] }} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[12px] text-[color:var(--text-primary)]">{m.name || m.id}</span>
                <span className="block truncate text-[10px] text-[color:var(--text-muted)]">{m.fileName} · {kb(m.fileBytes)}</span>
              </span>
            </button>
          ))}
          {!loadError && shown.length === 0 && <p className="p-3 text-[12px] text-[color:var(--text-muted)]">No models here yet.</p>}
        </div>
      </aside>

      {/* map */}
      <main className="relative min-w-0 flex-1">
        <ModelsMap
          basemap={basemap}
          models={mapModels}
          selectedId={sel?.id ?? null}
          editing={editing && f?.lng != null && f.lat != null ? { lng: f.lng, lat: f.lat, rings: editRings ?? [] } : null}
          placing={placing}
          flyTo={fly.to}
          flyToken={fly.token}
          onSelect={select}
          onPlace={(lng, lat) => { update({ lng: Math.round(lng * 1e7) / 1e7, lat: Math.round(lat * 1e7) / 1e7 }); setPlacing(false); }}
          onMove={(lng, lat) => update({ lng: Math.round(lng * 1e7) / 1e7, lat: Math.round(lat * 1e7) / 1e7 })}
        />
        <select className="absolute right-3 top-3 z-[500] !w-auto max-w-[200px] rounded-md border border-[color:var(--border)] bg-[color:var(--surface-1)] px-2 py-1 text-[12px] text-[color:var(--text-primary)]"
          value={basemap} onChange={(e) => { setBasemap(e.target.value); localStorage.setItem(BASEMAP_KEY, e.target.value); }}>
          {ALL_BASEMAPS.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
        {placing && (
          <div className="absolute left-1/2 top-3 z-[500] -translate-x-1/2 rounded-lg bg-black/75 px-3 py-1.5 text-[12px] text-white">
            Click where the model stands (the middle of its plot)
          </div>
        )}
        {busy && <div className="absolute bottom-3 left-1/2 z-[500] -translate-x-1/2 rounded-lg bg-black/75 px-3 py-1.5 text-[12px] text-white">{busy}</div>}
      </main>

      {/* side panel */}
      {(editing || importing || message) && (
        <aside className="flex w-[380px] shrink-0 flex-col overflow-y-auto border-l border-[color:var(--border)] bg-[color:var(--surface-1)] p-3 text-[12px]">
          {message && (
            <div className={`mb-3 rounded-md border px-2.5 py-2 ${message.kind === "ok" ? "border-emerald-500/30 text-emerald-300" : "border-red-500/30 text-red-300"}`}>
              {message.text}
            </div>
          )}

          {editing && f && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-[13px] font-semibold text-[color:var(--text-primary)]">{sel ? sel.name || sel.id : "New model"}</h2>
                {sel && <span className="rounded-full px-2 py-0.5 text-[10px]" style={{ background: STATUS_COLOR[sel.status] + "26", color: STATUS_COLOR[sel.status] }}>{STATUS_LABEL[sel.status]}</span>}
              </div>
              <div className="h-56"><ModelViewer glb={editing.glb} bearing={f.bearing} /></div>
              {sel && (
                <p className="text-[11px] text-[color:var(--text-muted)]">
                  {sel.fileName} · {kb(sel.fileBytes)}{sel.sizeM ? ` · ${sel.sizeM[0]} × ${sel.sizeM[2]} m, ${sel.sizeM[1]} m tall` : ""}
                  {sel.updatedBy ? ` · last change by ${sel.updatedBy}` : ""}
                </p>
              )}
              <div>
                <span className={label}>Name</span>
                <input className={input} value={f.name} onChange={(e) => update({ name: e.target.value })} placeholder="Shown on the map" />
              </div>
              {!sel && (
                <div>
                  <span className={label}>Id (file name, cannot change later)</span>
                  <input className={input} value={f.id} onChange={(e) => update({ id: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-") })} />
                </div>
              )}
              <div className="grid grid-cols-2 gap-2">
                <div><span className={label}>Latitude</span><Num value={f.lat} onChange={(v) => update({ lat: v })} step={0.00001} placeholder="click the map" /></div>
                <div><span className={label}>Longitude</span><Num value={f.lng} onChange={(v) => update({ lng: v })} step={0.00001} placeholder="click the map" /></div>
              </div>
              <button className={btn + " w-full"} onClick={() => setPlacing((p) => !p)}>
                <i className="ti ti-map-pin" /> {placing ? "Cancel placing" : "Place by clicking the map"} <span className="text-[color:var(--text-muted)]">(or drag the red pin)</span>
              </button>
              <div>
                <span className={label}>Turn (degrees clockwise) — {Math.round(f.bearing)}°</span>
                <div className="flex items-center gap-2">
                  <input type="range" min={0} max={359.5} step={0.5} value={f.bearing} onChange={(e) => update({ bearing: Number(e.target.value) })} className="flex-1" />
                  <div className="w-20"><Num value={f.bearing} onChange={(v) => update({ bearing: ((v ?? 0) % 360 + 360) % 360 })} step={0.5} /></div>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div><span className={label}>Scale</span><Num value={f.scale} onChange={(v) => update({ scale: v && v > 0 ? v : 1 })} step={0.01} /></div>
                <div><span className={label}>Raise (m)</span><Num value={f.altitude} onChange={(v) => update({ altitude: v ?? 0 })} step={0.5} /></div>
                <div><span className={label}>Front faces (°)</span><Num value={f.facing} onChange={(v) => update({ facing: v })} placeholder="135" /></div>
              </div>
              <label className="flex items-start gap-2 text-[12px] text-[color:var(--text-primary)]">
                <input type="checkbox" checked={f.replaceBuilding} onChange={(e) => update({ replaceBuilding: e.target.checked })} className="mt-0.5" />
                <span>Hide the plain 3D buildings under it <span className="block text-[10px] text-[color:var(--text-muted)]">Off only for things that stand on a street or roof, like buses.</span></span>
              </label>
              <div>
                <span className={label}>Note</span>
                <input className={input} value={f.note} onChange={(e) => update({ note: e.target.value })} placeholder="Who made it, sources…" />
              </div>

              <div className="flex flex-wrap gap-1.5 border-t border-[color:var(--border)] pt-3">
                {!sel && (
                  <>
                    <button className={btn} disabled={!!busy || f.lng == null} onClick={() => save("draft")}>Save as draft</button>
                    {canPublish && <button className={primary} disabled={!!busy || f.lng == null} onClick={() => save("live")}>Save and put on the map</button>}
                    <button className={btn} onClick={() => { setEditing(null); setPlacing(false); setMessage(null); }}>Cancel</button>
                  </>
                )}
                {sel && (
                  <>
                    <button className={primary} disabled={!!busy || !dirty || (sel.status === "live" && !canPublish)} onClick={() => save()}>Save</button>
                    {dirty && <button className={btn} onClick={() => setEditing({ ...editing, form: formOf(sel), outline: sel.outline, outlineChanged: false })}>Undo changes</button>}
                    {canPublish && sel.status !== "live" && <button className={btn} disabled={!!busy || dirty} onClick={() => changeStatus([sel.id], "live", `${sel.name || sel.id} is on the map now.`)}>Put on the map</button>}
                    {canPublish && sel.status === "live" && <button className={btn} disabled={!!busy} onClick={() => changeStatus([sel.id], "draft", `${sel.name || sel.id} is off the map (kept as a draft).`)}>Take off the map</button>}
                    <button className={btn} disabled={!!busy || (sel.status === "live" && !canPublish)} onClick={() => replaceInput.current?.click()}>Replace file…</button>
                    {canPublish && sel.status !== "removed" && <button className={danger} disabled={!!busy} onClick={() => changeStatus([sel.id], "removed", `${sel.name || sel.id} is removed (it can be brought back from Removed).`)}>Remove</button>}
                  </>
                )}
              </div>
              <input ref={replaceInput} type="file" accept=".glb,model/gltf-binary" hidden onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) replaceWith(file); }} />
              {sel?.status === "live" && dirty && <p className="text-[11px] text-amber-300">This model is on the map: saving changes it there for everyone.</p>}
            </div>
          )}

          {importing && (
            <div className="space-y-3">
              <h2 className="text-[13px] font-semibold text-[color:var(--text-primary)]">
                Import {importing.source.kind === "manifest" ? "from the designer's folder" : "Gebeta models.json"}
              </h2>
              <p className="text-[11px] text-[color:var(--text-muted)]">
                {importing.source.kind === "manifest"
                  ? "Each model is centred, compressed and outlined here, then uploaded. A model at the same spot as one on the map (within 25 m) becomes a new version of it."
                  : "Files and settings are kept exactly as they are (for moving the models already on the map into PlaceForge)."}
              </p>
              <div className="flex items-center gap-3">
                <label className="flex items-center gap-1.5"><input type="radio" checked={importing.status === "draft"} onChange={() => setImporting({ ...importing, status: "draft" })} /> As drafts</label>
                {canPublish && <label className="flex items-center gap-1.5"><input type="radio" checked={importing.status === "live"} onChange={() => setImporting({ ...importing, status: "live" })} /> Straight onto the map</label>}
              </div>
              <div className="flex gap-1.5">
                {!importing.running ? (
                  <button className={primary} onClick={runImport} disabled={!importing.rows.some((r) => r.include)}>
                    Bring in {importing.rows.filter((r) => r.include && !importing.done[r.key]?.startsWith("✓")).length}
                  </button>
                ) : (
                  <button className={btn} onClick={() => { stopImport.current = true; }}>Stop after this one</button>
                )}
                <button className={btn} disabled={importing.running} onClick={() => setImporting(null)}>Close</button>
              </div>
              <div className="divide-y divide-[color:var(--border)] rounded-md border border-[color:var(--border)]">
                {importing.rows.map((r) => {
                  const done = importing.done[r.key];
                  return (
                    <label key={r.key} className="flex items-start gap-2 px-2 py-1.5">
                      <input type="checkbox" className="mt-0.5" checked={r.include} disabled={!r.file || importing.running}
                        onChange={(e) => setImporting({ ...importing, rows: importing.rows.map((x) => (x.key === r.key ? { ...x, include: e.target.checked } : x)) })} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[12px] text-[color:var(--text-primary)]">{r.name || r.id}</span>
                        <span className="block truncate text-[10px] text-[color:var(--text-muted)]">
                          {r.problem ? r.problem : r.replaces ? `new version of ${r.replaces.id} (${STATUS_LABEL[r.replaces.status].toLowerCase()})` : `new: ${r.id}`}
                        </span>
                        {done && <span className={`block text-[10px] ${done.startsWith("✗") ? "text-red-400" : "text-emerald-400"}`}>{done}</span>}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {!editing && !importing && (
            <button className={btn + " mt-2"} onClick={() => setMessage(null)}>Close</button>
          )}
        </aside>
      )}

      {!editing && !importing && !message && (
        <div className="pointer-events-none absolute bottom-8 right-4 z-[400] hidden max-w-xs rounded-lg border border-[color:var(--border)] bg-[color:var(--surface-1)]/95 p-3 text-[11px] text-[color:var(--text-muted)] lg:block">
          <b className="text-[color:var(--text-primary)]">Making a model for the map</b>: one .glb (pictures inside it), 1 unit = 1 metre, Y up, −Z pointing north
          (turn it on this page if not). The page centres it on its plot and compresses it; the map hides the plain 3D buildings under it.
        </div>
      )}
    </div>
  );
}
