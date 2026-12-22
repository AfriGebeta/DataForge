"use client";

// Edit tasks in the map editor: your share of the work shows as dots on the map. Click a dot, look at
// its photo, drag the dot onto the real object, check the OSM tags, then Accept (adds a node to the
// working graph and marks the task done) or Skip. Every change is saved to the task as it happens.
//
// "Fix" tasks (buildings: off the road, add, height, redraw) work on what is already on the map: the
// task's outline shows which building, the mapper edits it with the normal tools (and can set its
// height here), then marks the task done. The edits themselves are saved with the editor's Save.

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { deleteTaskImage, listTaskImages, taskImageUrl, uploadTaskImage, type EditTask, type TaskImage, type TaskStatus } from "../tasks/api";
import { loadAround } from "../navigate";
import { AREA_MAX_Z, tileBounds } from "../lib/location";
import { tagsToText, textToTags, type AssignedFilter } from "../lib/tasks";
import type { EditorStore } from "../useEditorStore";
import PanelShell from "./PanelShell";
import TaskPhotoUploadDialog from "./TaskPhotoUploadDialog";

const btn =
  "rounded-lg border border-[color:var(--border)] bg-[color:var(--surface-2)] px-3 py-1.5 text-[12px] font-medium text-[color:var(--text-primary)] transition hover:bg-[color:var(--surface-3)] disabled:opacity-40";
const primary =
  "rounded-lg border border-[color:var(--orange-400)]/30 bg-[color:var(--orange-500)]/12 px-3 py-1.5 text-[12px] font-medium text-[color:var(--orange-400)] transition hover:bg-[color:var(--orange-500)]/20 disabled:opacity-40";
const select =
  "rounded-md border border-[color:var(--border)] bg-[color:var(--surface-1)] px-2 py-1 text-[12px] text-[color:var(--text-primary)]";
const heading = "text-[10px] font-semibold uppercase tracking-wide text-[color:var(--text-muted)]";

function metersBetween(a: [number, number], b: [number, number]): number {
  const R = 6371000;
  const dLat = ((b[0] - a[0]) * Math.PI) / 180;
  const dLon = ((b[1] - a[1]) * Math.PI) / 180;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos((a[0] * Math.PI) / 180) * Math.cos((b[0] * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

// The task's photos: the reference to compare against while placing the dot. Whoever works the task can add more.
function TaskPhotos({ taskId, imageCount, canEdit, onChange }: { taskId: number; imageCount: number; canEdit: boolean; onChange: () => void }) {
  const [imgs, setImgs] = useState<TaskImage[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    listTaskImages(taskId)
      .then((r) => live && setImgs(r))
      .catch((e) => live && setErr(e instanceof Error ? e.message : "Load failed"));
    return () => {
      live = false;
    };
  }, [taskId, imageCount]);

  async function upload(files: File[]) {
    if (!files.length) return;
    setBusy(true);
    setErr(null);
    try {
      for (const f of files) await uploadTaskImage(taskId, f);
      onChange();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      {imgs.map((im) => (
        <div key={im.id} className="relative">
          <a href={taskImageUrl(im.id)} target="_blank" rel="noreferrer" title="Open full size">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={taskImageUrl(im.id)} alt={`Task ${taskId} photo`} className="w-full rounded-md" />
          </a>
          {canEdit ? (
            <button
              type="button"
              className="absolute right-1 top-1 rounded-full bg-black/60 px-2 text-[12px] text-white"
              title="Remove photo"
              onClick={() => void deleteTaskImage(im.id).then(onChange).catch((e) => setErr(e instanceof Error ? e.message : "Failed"))}
            >
              ×
            </button>
          ) : null}
        </div>
      ))}
      {imgs.length === 0 ? <div className="rounded-md bg-[color:var(--surface-3)] px-2 py-3 text-center text-[11px] text-[color:var(--text-muted)]">No photo for this task</div> : null}
      {canEdit ? (
        <label className={cn(btn, "cursor-pointer text-center")}>
          {busy ? "Uploading…" : "Add photo"}
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            className="sr-only"
            disabled={busy}
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []); // snapshot before the input is cleared
              e.target.value = "";
              void upload(files);
            }}
          />
        </label>
      ) : null}
      {err ? <div className="text-red-400">{err}</div> : null}
    </div>
  );
}

// What to do, per building task type; other fix types show their note only.
const FIX_HOWTO: Record<string, string> = {
  building_off_road: "Move or reshape the outlined building so it no longer covers the road (keep the real building, just off the road), then Mark done.",
  building_add: "Google found a building with a place in it here, drawn over the road. Draw the real building next to the road (building=yes), then Mark done.",
  building_height: "Select the building, check its height (about 3 m per floor) and set it below, then Mark done.",
  building_redraw: "This outline covers a whole block. Delete it and draw the separate houses, then Mark done.",
};

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

// A fix task: facts, the selected building's height, Mark done / Skip.
function FixTask({ store, sel }: { store: EditorStore; sel: EditTask }) {
  const t = store.tasks;
  const entry = store.selection.length === 1 && store.selection[0].type === "way" ? store.selection[0] : null;
  const way = entry ? store.graph.get("way", entry.id) : undefined;
  const isBuilding = !!way?.tags.building;
  const measured = num(sel.data?.height);
  const roadShare = num(sel.data?.roadShare);
  const current = way?.tags.height ?? "";
  // Re-keyed on the building, so the box resets when another one is selected.
  const key = String(way?.id ?? "");
  const [height, setHeight] = useState<{ key: string; text: string }>({ key: "", text: "" });
  const heightText = height.key === key ? height.text : current || (measured != null ? String(Math.round(measured)) : "");
  const h = Number(heightText.replace(",", "."));
  const heightOk = heightText.trim() !== "" && Number.isFinite(h) && h >= 2 && h <= 400;

  function applyHeight() {
    if (!way || !heightOk) return;
    if (!store.changeset) {
      store.flash("Start an editing session first — setting a height changes the map.");
      return;
    }
    store.changeTags("way", way.id, { ...way.tags, height: String(+h.toFixed(1)) });
    store.flash(`height=${+h.toFixed(1)} set on the building — save your changes when ready`);
  }

  async function done() {
    // The way it was about, once it has a real id (a new, unsaved one is negative).
    const osmWayId = way && way.id > 0 ? way.id : undefined;
    if (await t.save(sel.id, { status: "done", ...(osmWayId ? { osmWayId } : {}) })) {
      t.setSelectedId(null);
      if (store.hasUnsavedChanges) store.flash("Task done — remember to save your map changes");
    }
  }

  async function setStatus(status: "pending" | "skipped") {
    await t.save(sel.id, { status });
    t.setSelectedId(null);
  }

  return (
    <>
      <div className="text-[11px] text-[color:var(--text-primary)]">{FIX_HOWTO[sel.type] ?? sel.note}</div>
      <div className="text-[11px] text-[color:var(--text-muted)]">
        {FIX_HOWTO[sel.type] && sel.note ? <div>{sel.note}</div> : null}
        {roadShare != null ? <div>{Math.round(roadShare * 100)}% of it is on the road</div> : null}
        {measured != null ? <div>Google measured about {Math.round(measured)} m (≈ {Math.max(1, Math.round(measured / 3))} floors)</div> : null}
        <div>
          {STATUS_LABEL[sel.status]}
          {sel.osmWayId ? ` · way ${sel.osmWayId}` : ""}
        </div>
      </div>

      <div className={heading}>Height</div>
      {isBuilding && way ? (
        <div className="flex flex-col gap-1.5">
          <div className="text-[11px] text-[color:var(--text-muted)]">
            Selected building (way {way.id}){current ? `: height=${current}` : ": no height"}
            {way.tags["building:levels"] ? `, building:levels=${way.tags["building:levels"]}` : ""}
          </div>
          <div className="flex items-center gap-2">
            <input
              value={heightText}
              onChange={(e) => setHeight({ key, text: e.target.value })}
              inputMode="decimal"
              className="w-20 rounded-md border border-[color:var(--border)] bg-[color:var(--surface-1)] px-2 py-1 text-[12px] text-[color:var(--text-primary)]"
              aria-label="Height in metres"
            />
            <span className="text-[11px] text-[color:var(--text-muted)]">m</span>
            <button type="button" className={btn} disabled={!heightOk || heightText === current} onClick={applyHeight}>
              Set height
            </button>
          </div>
        </div>
      ) : (
        <div className="text-[11px] text-[color:var(--text-muted)]">Click the building on the map to see or change its height.</div>
      )}

      <div className="flex flex-wrap gap-2">
        {sel.status === "pending" ? (
          <>
            <button type="button" className={primary} onClick={done}>
              Mark done
            </button>
            <button type="button" className={btn} onClick={() => setStatus("skipped")}>
              Skip
            </button>
          </>
        ) : (
          <button type="button" className={btn} onClick={() => setStatus("pending")}>
            Move back to pending
          </button>
        )}
      </div>
    </>
  );
}

const STATUS_LABEL: Record<TaskStatus, string> = { pending: "Pending", done: "Done (accepted)", skipped: "Skipped" };

const LIST_WINDOW = 100; // rows drawn around the current one; the list can hold thousands

const ROW_STATUS: Record<TaskStatus, { text: string; cls: string }> = {
  done: { text: "✓ Edited", cls: "text-green-500" },
  skipped: { text: "Skipped", cls: "text-amber-500" },
  pending: { text: "Not edited", cls: "text-[color:var(--text-muted)]" },
};

// All the tasks behind the current filters and which are already edited. Click a row to go to it.
function TaskList({ t, onOpen }: { t: EditorStore["tasks"]; onOpen: (task: EditTask) => void }) {
  const box = useRef<HTMLUListElement>(null);
  const items = t.list;
  const current = items ? items.findIndex((x) => x.id === t.currentId) : -1;
  const from = Math.max(0, Math.min(current - LIST_WINDOW / 2, (items?.length ?? 0) - LIST_WINDOW));

  // Keep the current row in sight, scrolling only the list (not the whole panel).
  useEffect(() => {
    const ul = box.current;
    const li = ul?.querySelector<HTMLElement>("[aria-current]");
    if (ul && li) ul.scrollTop = li.offsetTop - ul.clientHeight / 2 + li.clientHeight / 2;
  }, [current, items]);

  if (!items) return <div className="text-[11px] text-[color:var(--text-muted)]">Loading the task list…</div>;

  const n = { done: 0, skipped: 0, pending: 0 };
  for (const x of items) n[x.status]++;
  const total =
    t.assigned === "me"
      ? `${items.length} assigned to you`
      : t.assigned === "unassigned"
        ? `${items.length} unassigned`
        : `${items.length} tasks, ${items.filter((x) => x.assignedToId).length} assigned`;

  return (
    <>
      <div className={heading}>All tasks</div>
      <div className="text-[11px] text-[color:var(--text-primary)]">
        {total} · {n.done} edited · {n.skipped} skipped · {n.pending} left
      </div>
      <ul ref={box} className="relative max-h-48 shrink-0 overflow-y-auto rounded-md border border-[color:var(--border)]">
        {items.slice(from, from + LIST_WINDOW).map((x, i) => (
          <li key={x.id} aria-current={x.id === t.currentId ? "true" : undefined}>
            <button
              type="button"
              onClick={() => onOpen(x)}
              title={x.assignedToName ? `Assigned to ${x.assignedToName}` : "Unassigned"}
              className={cn("flex w-full items-center gap-2 px-2 py-1 text-left text-[11px] hover:bg-[color:var(--surface-3)]", x.id === t.currentId && "bg-[color:var(--orange-500)]/15")}
            >
              <span className="w-8 shrink-0 tabular-nums text-[color:var(--text-muted)]">{from + i + 1}.</span>
              <span className="min-w-0 flex-1 truncate text-[color:var(--text-primary)]">
                {t.typeById.get(x.type)?.label ?? x.type.replace(/_/g, " ")} #{x.id}
              </span>
              <span className={cn("shrink-0", ROW_STATUS[x.status].cls)}>{ROW_STATUS[x.status].text}</span>
            </button>
          </li>
        ))}
      </ul>
      {items.length > LIST_WINDOW ? (
        <div className="text-[10px] text-[color:var(--text-muted)]">
          Rows {from + 1}–{from + LIST_WINDOW} of {items.length}
        </div>
      ) : null}
    </>
  );
}

export default function TasksPanel({ store, onClose }: { store: EditorStore; onClose: () => void }) {
  const t = store.tasks;
  const { selectedId } = t;
  const sel = selectedId != null ? t.byId.get(selectedId) : undefined;
  // Re-keyed on the selected id, so the tag editor resets to that task's saved tags.
  const [tagState, setTagState] = useState<{ id: number | null; text: string }>({ id: null, text: "" });
  const tagText = tagState.id === selectedId ? tagState.text : sel ? tagsToText(sel.tags) : "";
  const setTagText = (text: string) => setTagState({ id: selectedId, text });
  const [uploadOpen, setUploadOpen] = useState(false);
  const movedBy = sel ? metersBetween([sel.sourceLat, sel.sourceLon], [sel.lat, sel.lon]) : 0;
  const typeOf = (id: string) => t.typeById.get(id);

  function show(task: EditTask) {
    const map = store.mapRef.current;
    if (task.z <= AREA_MAX_Z) {
      // An area task: show the whole tile (it is outlined on the map), roads load as you pan.
      const b = tileBounds({ z: task.z, x: task.x, y: task.y });
      map?.fitBounds([[b.minLat, b.minLon], [b.maxLat, b.maxLon]], { padding: [30, 30], animate: false });
      return;
    }
    map?.setView([task.lat, task.lon], Math.max(map.getZoom(), 19));
    // Load the roads there too, but never over unsaved edits (a load replaces the working data).
    if (store.autoLoad && !store.hasUnsavedChanges) loadAround(store, task.lat, task.lon, 18);
  }

  function go(dir: 1 | -1) {
    const next = t.step(dir);
    if (next) show(next);
    else if (t.enabledTypes.size === 0) store.flash("Tick at least one type first.");
    else store.flash("No tasks match these filters.");
  }

  async function accept() {
    if (!sel) return;
    if (!store.changeset) {
      store.flash("Start an editing session first — accepting adds a node to the map.");
      return;
    }
    const tags = textToTags(tagText);
    if (Object.keys(tags).length === 0) {
      store.flash("Add at least one tag (key=value) before accepting.");
      return;
    }
    // Mark it done first: the server refuses (e.g. a photo is required) before any node is created.
    const row = await t.save(sel.id, { tags, lat: sel.lat, lon: sel.lon, status: "done" });
    if (!row) return;
    const placeholderId = store.createPoint(sel.lat, sel.lon, tags);
    t.linkNode(store.changeset.id, placeholderId, sel.id); // so Save can record the real node id
    t.setSelectedId(null);
    store.flash("Node added — review and save when ready");
  }

  async function setStatus(status: "pending" | "skipped") {
    if (!sel) return;
    await t.save(sel.id, { status, tags: textToTags(tagText) });
    t.setSelectedId(null);
  }

  return (
    <PanelShell
      title="Edit tasks"
      onClose={() => {
        t.setSelectedId(null);
        t.setOpen(false);
        onClose();
      }}
    >
      {t.error ? <div className="text-red-400">{t.error}</div> : null}

      {t.types.length ? (
        <>
          <div className="text-[10px] text-[color:var(--text-muted)]">
            Dots load from zoom 15{t.loading ? " — loading…" : ""}. Use Next (or click a dot), drag it onto the real object, check the tags, then Accept. Building tasks: fix the outlined building, then Mark done. Every change is saved.
          </div>

          <div className="flex flex-wrap gap-2">
            <button type="button" className={btn} onClick={() => setUploadOpen(true)}>
              Upload photos…
            </button>
            {t.isAdmin ? (
              <Link className={btn} href="/osm-editor/tasks">
                Manage &amp; assign
              </Link>
            ) : null}
          </div>
          {uploadOpen ? (
            <TaskPhotoUploadDialog
              kinds={t.types}
              getCenter={() => {
                const c = store.mapRef.current?.getCenter();
                return c ? { lat: c.lat, lon: c.lng } : null;
              }}
              onClose={() => setUploadOpen(false)}
              onDone={() => (t.setAssigned("me"), t.setStatus("pending"), t.reload())}
            />
          ) : null}

          <div className={heading}>Show</div>
          <div className="flex gap-2">
            <select value={t.status} onChange={(e) => (t.setSelectedId(null), t.setStatus(e.target.value as TaskStatus))} className={cn(select, "min-w-0 flex-1")}>
              {(Object.keys(STATUS_LABEL) as TaskStatus[]).map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABEL[s]}
                </option>
              ))}
            </select>
            <select value={t.assigned} onChange={(e) => (t.setSelectedId(null), t.setAssigned(e.target.value as AssignedFilter))} className={cn(select, "min-w-0 flex-1")}>
              <option value="me">Assigned to me</option>
              {t.isAdmin ? <option value="unassigned">Unassigned</option> : null}
              {t.isAdmin ? <option value="all">Everyone</option> : null}
            </select>
          </div>

          <div className={heading}>Types (pending)</div>
          <div className="flex flex-col gap-1">
            {t.types.map((ty) => (
              <label key={ty.id} className="flex items-center gap-2 text-[12px] text-[color:var(--text-primary)]">
                <input type="checkbox" checked={t.enabledTypes.has(ty.id)} onChange={() => t.toggleType(ty.id)} />
                <span className="h-2.5 w-2.5 shrink-0 rounded-full border border-black/50" style={{ background: ty.color }} />
                {ty.label}
                <span className="ml-auto tabular-nums text-[color:var(--text-muted)]">{t.typeCounts[ty.id] ?? 0}</span>
              </label>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <button type="button" className={btn} disabled={!t.list} onClick={() => go(-1)}>
              ← Previous
            </button>
            <button type="button" className={cn(primary, "flex-1")} disabled={!t.list} onClick={() => go(1)}>
              Next →
            </button>
            {t.position ? (
              <span className="text-[11px] tabular-nums text-[color:var(--text-muted)]">
                {t.position.index} / {t.position.total}
              </span>
            ) : null}
          </div>

          {sel ? (
            <div className="flex flex-col gap-2 rounded-lg border border-[color:var(--orange-400)]/30 p-2">
              <div className="flex items-center gap-2 font-semibold text-[color:var(--text-primary)]">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full border border-black/50" style={{ background: typeOf(sel.type)?.color ?? "#888" }} />
                {typeOf(sel.type)?.label ?? sel.type.replace(/_/g, " ")}
                <span className="ml-auto text-[11px] font-normal text-[color:var(--text-muted)]">#{sel.id}</span>
              </div>
              {sel.mode !== "fix" || sel.imageCount > 0 ? (
                <TaskPhotos taskId={sel.id} imageCount={sel.imageCount} canEdit={t.isAdmin || sel.status === "pending"} onChange={t.reload} />
              ) : null}
              {sel.mode === "fix" ? (
                <FixTask key={sel.id} store={store} sel={sel} />
              ) : (
                <>
              <div className="text-[11px] text-[color:var(--text-muted)]">
                {sel.note ? <div className="break-all">{sel.note}</div> : null}
                <div>
                  {STATUS_LABEL[sel.status]}
                  {sel.osmNodeId ? ` · OSM node ${sel.osmNodeId}` : ""}
                </div>
                <div>
                  {sel.lat.toFixed(6)}, {sel.lon.toFixed(6)}
                  {movedBy > 0.5 ? ` — moved ${movedBy.toFixed(1)} m` : ""}
                </div>
                <a className="underline" target="_blank" rel="noreferrer" href={`https://www.mapillary.com/app/?lat=${sel.sourceLat}&lng=${sel.sourceLon}&z=19`}>
                  Street-level photos here
                </a>
              </div>
              <div className={heading}>OSM tags (key=value per line)</div>
              <textarea
                value={tagText}
                onChange={(e) => setTagText(e.target.value)}
                rows={4}
                spellCheck={false}
                className="w-full rounded-md border border-[color:var(--border)] bg-[color:var(--surface-1)] px-2 py-1 font-mono text-[12px] text-[color:var(--text-primary)] outline-none focus:border-[color:var(--orange-400)]/50"
              />
              <div className="flex flex-wrap gap-2">
                {sel.status === "pending" ? (
                  <>
                    <button type="button" className={primary} onClick={accept}>
                      Accept
                    </button>
                    <button type="button" className={btn} onClick={() => setStatus("skipped")}>
                      Skip
                    </button>
                    <button type="button" className={btn} disabled={movedBy < 0.01} onClick={() => t.resetPosition(sel.id)}>
                      Reset position
                    </button>
                  </>
                ) : (
                  <button type="button" className={btn} onClick={() => setStatus("pending")}>
                    Move back to pending
                  </button>
                )}
              </div>
                </>
              )}
            </div>
          ) : (
            <div className="text-[11px] text-[color:var(--text-muted)]">No dot selected.</div>
          )}

          <TaskList t={t} onOpen={(task) => (t.visit(task), show(task))} />
        </>
      ) : (
        <div className="text-[color:var(--text-muted)]">Loading…</div>
      )}
    </PanelShell>
  );
}
