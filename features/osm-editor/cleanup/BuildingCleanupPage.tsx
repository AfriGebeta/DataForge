"use client";

// Building cleanup — fake building outlines on main roads and inside roundabouts, found in the map
// editor's data by PlaceForge's scripts/building_cleanup and checked against the satellite picture.
// Each has a score (0-100, how sure the scanner is that it is fake). PlaceForge approves the ones at or
// above the run's auto-approve score; a reviewer looks at the before/after pictures of the rest and
// approves the removal or rejects it (the building is real). "Delete in map editor" then deletes the
// approved ones like any map edit: in a changeset, each only if nobody edited it since the scan.
// An admin can divide a run's review between people, as edit tasks are split: each reviewer gets a
// compact area and sees "Assigned to me"; a building given to someone is theirs to decide (or an admin's).

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Check, EyeOff, History, MapPin, RotateCcw, Trash2, Users, X } from "lucide-react";
import { fetchUsers } from "@/features/system/users/api";
import type { AdminUser } from "@/features/system/users/types";
import { fetchCurrentAdmin } from "@/features/verification/verification-queue/api";
import { formatMapParam } from "../lib/location";
import {
  applyRun, assignRun, candidateImageUrl, deleteRun, listCandidates, listRuns, reviewCandidates, runPeople, unassignRun,
  type CandidateResult, type CandidateStatus, type CleanupCandidate, type CleanupRun, type PersonProgress,
} from "./api";

const PAGE_SIZE = 24;
const REVIEWERS = new Set(["ADMIN", "DATA_REVIEWER", "DATA_VALIDATOR"]);
// deleting in the map editor needs its write role
const EDITORS = new Set(["ADMIN", "DATA_VALIDATOR"]);
const nameOf = (u: AdminUser) => u.fullName || u.email;

const input =
  "rounded-md border border-[color:var(--border)] bg-[color:var(--surface-1)] px-2.5 py-1.5 text-[12px] text-[color:var(--text-primary)] outline-none focus:border-[color:var(--orange-400)]/50";
const btn =
  "inline-flex items-center justify-center gap-1.5 rounded-lg border border-[color:var(--border)] bg-[color:var(--surface-2)] px-3 py-1.5 text-[12px] font-medium text-[color:var(--text-primary)] transition hover:bg-[color:var(--surface-3)] disabled:opacity-40";
const primary = btn + " !bg-[color:var(--orange-400)]/20";

const TABS: { id: string; label: string; status: CandidateStatus[]; result?: string; applied?: boolean; count: (r: CleanupRun) => number }[] = [
  { id: "pending", label: "To review", status: ["pending"], count: (r) => r.pending },
  { id: "auto", label: "Approved automatically", status: ["auto_approved"], count: (r) => r.autoApproved },
  { id: "approved", label: "Approved by a person", status: ["approved"], count: (r) => r.approved },
  { id: "rejected", label: "Rejected (kept)", status: ["rejected"], count: (r) => r.rejected },
  { id: "skipped", label: "Not deleted", status: [], result: "skipped", applied: true, count: (r) => r.skipped },
  { id: "all", label: "All", status: [], count: (r) => r.autoApproved + r.pending + r.approved + r.rejected },
];

const RESULT_LABEL: Record<Exclude<CandidateResult, "">, string> = {
  deleted: "deleted in the map editor",
  changed: "not deleted: edited after the scan",
  gone: "not deleted: already gone",
  in_relation: "not deleted: part of a relation",
  failed: "not deleted: error",
  left_out: "left out of the map tiles",
};

const STATUS_LABEL: Record<CandidateStatus, string> = {
  auto_approved: "approved automatically",
  pending: "to review",
  approved: "approved",
  rejected: "rejected — kept",
};

const pct = (v: number | null | undefined) => (v == null ? "—" : `${Math.round(v * 100)}%`);

function scoreColor(score: number, auto: number) {
  if (score >= auto) return "#3cb44b";
  if (score >= 60) return "#f58231";
  return "#e6194b";
}

function Card({ c, run, canReview, selected, busy, onSelect, onReview }: {
  c: CleanupCandidate;
  run: CleanupRun;
  canReview: boolean;
  selected: boolean;
  busy: boolean;
  onSelect: () => void;
  onReview: (status: "approved" | "rejected" | "pending") => void;
}) {
  const d = c.details ?? {};
  const open = run.status === "review" && canReview;
  return (
    <div className={`flex flex-col gap-2 rounded-lg border p-2 ${selected ? "border-[color:var(--orange-400)]" : "border-[color:var(--border)]"} bg-[color:var(--surface-1)]`}>
      <div className="flex items-center gap-2">
        {open ? <input type="checkbox" checked={selected} onChange={onSelect} /> : null}
        <span className="rounded px-1.5 py-0.5 text-[12px] font-semibold text-white" style={{ background: scoreColor(c.score, run.autoApproveScore) }} title="How sure the scanner is that this building is fake">
          {c.score}
        </span>
        <span className="font-medium">{c.reason === "roundabout" ? "Inside a roundabout" : "On a main road"}</span>
        {c.osmWayId ? (
          <span className="text-[color:var(--text-muted)]" title="The building's way in the map editor, and its version when scanned">way {c.osmWayId} v{c.osmVersion}</span>
        ) : (
          <span className="text-[color:var(--text-muted)]" title="From the merged building data the map tiles are built from (Google, Microsoft, OSM); not in the map editor">
            tile data{c.details.heightM ? ` · ${c.details.heightM} m high` : ""}
          </span>
        )}
        <span className="ml-auto text-[color:var(--text-muted)]">#{c.id}</span>
      </div>
      {c.hasImages ? (
        <div className="grid grid-cols-2 gap-1">
          {(["before", "after"] as const).map((w) => (
            <a key={w} href={candidateImageUrl(c.id, w)} target="_blank" rel="noreferrer" className="relative block">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={candidateImageUrl(c.id, w)} alt={`${w} removing building ${c.id}`} loading="lazy" className="aspect-square w-full rounded-md object-cover" />
              <span className="absolute left-1 top-1 rounded bg-black/60 px-1.5 text-[11px] text-white">{w === "before" ? "Now" : "After removal"}</span>
            </a>
          ))}
        </div>
      ) : (
        <div className="flex aspect-[2/1] items-center justify-center rounded-md bg-[color:var(--surface-2)] text-[color:var(--text-muted)]">No picture — open it on the map</div>
      )}
      <div className="grid grid-cols-2 gap-x-3 text-[11px] text-[color:var(--text-secondary)]">
        {c.reason === "roundabout" ? <span>Inside the island: {pct(d.inRoundabout)}</span> : <span>On the main road: {pct(d.onMainRoad)}</span>}
        <span title="Share of it with the colour of the road's asphalt in the picture (— = in shadow, can't tell)">Looks like road: {pct(d.looksLikeRoad)}</span>
        <span>Size: {d.areaM2 != null ? `${Math.round(d.areaM2)} m²` : "—"}</span>
        <span>{STATUS_LABEL[c.status]}{c.reviewedByName ? ` by ${c.reviewedByName}` : ""}</span>
        {c.assignedToName ? <span className="col-span-2" title="This building was given to this reviewer">For {c.assignedToName}</span> : null}
      </div>
      {d.mappedOnPurpose?.length ? (
        <div className="text-[11px] text-[color:var(--orange-400)]" title={Object.entries(d.tags ?? {}).map(([k, v]) => `${k}=${v}`).join("\n")}>
          Has {d.mappedOnPurpose.join(", ")}{d.tags?.name ? ` “${d.tags.name}”` : ""}: someone mapped it on purpose, check it
        </div>
      ) : null}
      {c.result ? (
        <div className={`text-[11px] font-medium ${c.result === "deleted" || c.result === "left_out" ? "text-[#3cb44b]" : "text-[color:var(--orange-400)]"}`}>
          {RESULT_LABEL[c.result]}
          {c.changesetId ? <> · <Link className="underline" href={`/osm-editor/history?changeset=${c.changesetId}`}>changeset {c.changesetId}</Link></> : null}
        </div>
      ) : null}
      <div className="flex flex-wrap gap-1.5">
        <Link className={btn} href={`/osm-editor#map=${formatMapParam(19, c.lat, c.lon)}`} target="_blank"><MapPin size={12} /> Map</Link>
        {open && c.status !== "approved" && c.status !== "auto_approved" ? (
          <button className={primary} disabled={busy} onClick={() => onReview("approved")} title="It is fake: remove it"><Check size={12} /> Remove</button>
        ) : null}
        {open && c.status !== "rejected" ? (
          <button className={btn} disabled={busy} onClick={() => onReview("rejected")} title="It is a real building: keep it"><X size={12} /> Keep</button>
        ) : null}
        {open && (c.status === "approved" || c.status === "rejected") ? (
          <button className={btn} disabled={busy} onClick={() => onReview("pending")} title="Back to the review list"><RotateCcw size={12} /> Undo</button>
        ) : null}
      </div>
    </div>
  );
}

export default function BuildingCleanupPage() {
  const [me, setMe] = useState<{ id?: string; admin: boolean; reviewer: boolean; editor: boolean } | null>(null);
  const [runs, setRuns] = useState<CleanupRun[]>([]);
  const [runId, setRunId] = useState<number | null>(null);
  const [tab, setTab] = useState("pending");
  const [reason, setReason] = useState("");
  const [sort, setSort] = useState("-score");
  // "" anyone, "me", "unassigned" or a user id. Set when the run changes: a reviewer given a share starts on it.
  const [assigned, setAssigned] = useState("");
  const [people, setPeople] = useState<PersonProgress[]>([]);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [workers, setWorkers] = useState<Set<string>>(new Set());
  const [onlyUnassigned, setOnlyUnassigned] = useState(true);
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState<CleanupCandidate[]>([]);
  const [total, setTotal] = useState(0);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const reload = useCallback(() => setReloadKey((k) => k + 1), []);

  useEffect(() => {
    void fetchCurrentAdmin()
      .then((m) => setMe({
        id: m?.adminId,
        admin: m?.permissionLevel === "ADMIN",
        reviewer: REVIEWERS.has(m?.permissionLevel ?? ""),
        editor: EDITORS.has(m?.permissionLevel ?? ""),
      }))
      .catch(() => setMe({ admin: false, reviewer: false, editor: false }));
  }, []);

  useEffect(() => {
    if (!me?.admin) return;
    void fetchUsers({ pageSize: 100 })
      .then((r) => setUsers(r.data.filter((u) => u.isActive && REVIEWERS.has(u.role))))
      .catch(() => {});
  }, [me?.admin]);

  useEffect(() => {
    if (!runId) return;
    void runPeople(runId).then(setPeople).catch(() => setPeople([]));
  }, [runId, reloadKey]);

  // A new run opens on the reviewer's own share if they have one, otherwise on everything.
  useEffect(() => {
    if (!runId || !me) return;
    let cancelled = false;
    void runPeople(runId)
      .then((p) => {
        if (!cancelled) setAssigned(!me.admin && p.some((x) => x.workerId === me.id) ? "me" : "");
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [runId, me]);

  useEffect(() => {
    void listRuns()
      .then((r) => {
        setRuns(r);
        setRunId((cur) => (cur && r.some((x) => x.id === cur) ? cur : r[0]?.id ?? null));
      })
      .catch((e) => setMsg(e instanceof Error ? e.message : "Load failed"));
  }, [reloadKey]);

  const run = runs.find((r) => r.id === runId) ?? null;
  const current = TABS.find((t) => t.id === tab);
  const statusKey = (current?.status ?? []).join(",");
  const result = current?.result ?? "";

  useEffect(() => {
    if (!runId) return;
    void listCandidates(runId, { status: statusKey ? (statusKey.split(",") as CandidateStatus[]) : [], result, reason, assigned, sort, limit: PAGE_SIZE, offset: page * PAGE_SIZE })
      .then((r) => {
        setRows(r.items);
        setTotal(r.total);
      })
      .catch((e) => setMsg(e instanceof Error ? e.message : "Load failed"));
  }, [runId, statusKey, result, reason, assigned, sort, page, reloadKey]);

  async function act(fn: () => Promise<string>) {
    setBusy(true);
    setMsg(null);
    try {
      setMsg(await fn());
      setSelected(new Set());
      reload();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Failed");
    } finally {
      setBusy(false);
    }
  }

  const review = (ids: number[], s: "approved" | "rejected" | "pending") =>
    run && act(async () => {
      const r = await reviewCandidates(run.id, ids, s);
      const others = r.notYours ? ` (${r.notYours} given to someone else left alone)` : "";
      return `${r.updated} ${s === "approved" ? "marked for removal" : s === "rejected" ? "kept" : "back to review"}${others}`;
    });

  const flip = (id: number) => setSelected((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return n;
  });

  if (!me) return null;
  const canReview = me.reviewer && run?.status === "review";
  // A building given to someone is theirs to decide; an admin may decide any.
  const mayDecide = (c: CleanupCandidate) => me.admin || !c.assignedToId || c.assignedToId === me.id;
  const decidable = rows.filter(mayDecide);
  const waiting = people.reduce((n, p) => n + p.pending, 0);
  const split = () =>
    run && act(async () => {
      const r = await assignRun(run.id, [...workers], onlyUnassigned);
      return `Gave ${r.total} buildings to ${Object.keys(r.perWorker).length} people`;
    });
  const takeBack = () => run && act(async () => `Took back ${(await unassignRun(run.id)).unassigned} buildings`);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-4 p-6 text-[12px] text-[color:var(--text-primary)]">
      <div>
        <h1 className="text-lg font-semibold">Building cleanup</h1>
        <p className="text-[color:var(--text-muted)]">
          Fake building outlines on main roads and in roundabouts, checked against the satellite picture. A score of{" "}
          {run?.autoApproveScore ?? 80} or more is approved automatically; compare the pictures of the others and choose <b>Remove</b> (it is not a
          real building) or <b>Keep</b>. When the review is done, <b>Delete in map editor</b> deletes the approved ones in a changeset, like any
          map edit; a building someone edited after the scan is left alone. A <b>tile data</b> run checks the buildings the map tiles are built
          from (Google, Microsoft, OSM) that are not in the map editor: <b>Leave out of the map</b> puts the approved ones on the list the tile
          builds leave out.
        </p>
      </div>
      {msg ? <div className="rounded-md border border-[color:var(--border)] bg-[color:var(--surface-2)] px-3 py-2">{msg}</div> : null}

      {!runs.length ? (
        <div className="rounded-lg border border-[color:var(--border)] p-6 text-center text-[color:var(--text-muted)]">
          No runs yet. An admin uploads one with <code>scripts/building_cleanup/building_cleanup.py scan --api …</code> (see its README in PlaceForge).
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-[color:var(--border)] p-3">
            <select className={input} style={{ width: "auto" }} value={runId ?? ""} onChange={(e) => { setRunId(Number(e.target.value)); setPage(0); setSelected(new Set()); }}>
              {runs.map((r) => (
                <option key={r.id} value={r.id}>
                  Run {r.id}{r.source === "merged" ? " · tile data" : ""}{r.area ? ` · ${r.area}` : ""} · {r.createdAt.slice(0, 10)}
                  {r.status === "applied" ? (r.source === "merged" ? " · left out of the map" : " · deleted in map editor") : ""}
                </option>
              ))}
            </select>
            {run ? (
              <>
                <span><b>{run.autoApproved}</b> automatic</span>
                <span><b>{run.pending}</b> to review</span>
                <span><b>{run.approved}</b> approved</span>
                <span><b>{run.rejected}</b> kept</span>
                {run.status === "applied" ? (
                  run.source === "merged"
                    ? <span><b>{run.leftOut}</b> left out of the map</span>
                    : <span><b>{run.deleted}</b> deleted · <b>{run.skipped}</b> not deleted</span>
                ) : null}
                <span className="text-[color:var(--text-muted)]">
                  {run.status === "applied"
                    ? `${run.source === "merged" ? "left out of the map" : "deleted in the map editor"} ${run.appliedAt?.slice(0, 10) ?? ""}${run.appliedByName ? ` by ${run.appliedByName}` : ""}`
                    : run.status === "applying"
                      ? run.stale
                        ? `deleting stopped half way (no progress since ${run.applyingAt?.slice(11, 16) ?? "?"} UTC)`
                        : "deleting in the map editor…"
                      : "in review"}
                  {run.createdByName ? ` · uploaded by ${run.createdByName}` : ""}
                </span>
                {run.changesetIds?.length ? (
                  <span className="flex flex-wrap items-center gap-1.5">
                    <History size={12} />
                    {run.changesetIds.map((id) => (
                      <Link key={id} className="underline" href={`/osm-editor/history?changeset=${id}`}>changeset {id}</Link>
                    ))}
                  </span>
                ) : null}
                <div className="ml-auto flex gap-1.5">
                  {me.editor && run.source === "merged" && run.status === "review" ? (
                    <button className={primary} disabled={busy || run.autoApproved + run.approved === 0}
                      title="Put the approved buildings on the list the map tile builds leave out. Nothing is deleted in the map editor."
                      onClick={() => {
                        const n = run.autoApproved + run.approved;
                        const wait = run.pending > 0 ? `\n\n${run.pending} still wait for review; they will not be left out.` : "";
                        if (!window.confirm(`Leave ${n} approved buildings out of the map? They go on the list the tile builds read, and disappear at the next tile build.${wait}`)) return;
                        void act(async () => {
                          const r = await applyRun(run.id, run.pending > 0);
                          return `${r.leftOut} buildings are on the leave-out list; they disappear from the map at the next tile build`;
                        });
                      }}>
                      <EyeOff size={12} /> Leave out of the map
                    </button>
                  ) : null}
                  {me.editor && run.source !== "merged" && (run.status === "review" || run.stale) ? (
                    <button className={primary} disabled={busy || run.autoApproved + run.approved === 0}
                      title={run.stale
                        ? "The last delete stopped half way (server restart?). Carry on with the buildings it did not get to."
                        : "Open a changeset and delete the approved buildings in the map editor"}
                      onClick={() => {
                        const n = run.autoApproved + run.approved;
                        const wait = run.pending > 0 ? `\n\n${run.pending} still wait for review; they will not be deleted.` : "";
                        const ask = run.stale
                          ? `The last delete stopped half way. Carry on deleting the approved buildings it did not get to? It goes on in a new changeset under your name.${wait}`
                          : `Delete ${n} approved buildings in the map editor? They go into a changeset under your name; a building someone edited after the scan is left alone.${wait}`;
                        if (!window.confirm(ask)) return;
                        void act(async () => {
                          const r = await applyRun(run.id, run.pending > 0);
                          const where = r.changesetIds.length ? ` in changeset ${r.changesetIds.join(", ")}` : "";
                          return `Deleted ${r.deleted} buildings${where}${r.skipped ? `; ${r.skipped} not deleted (see “Not deleted”)` : ""}`;
                        });
                      }}>
                      <Trash2 size={12} /> {run.stale ? "Carry on deleting" : "Delete in map editor"}
                    </button>
                  ) : null}
                  {me.admin ? (
                    <button className={btn} disabled={busy}
                      onClick={() => {
                        const after = run.source === "merged"
                          ? "Its buildings come off the leave-out list and are back on the map at the next tile build."
                          : "Buildings already deleted in the map editor stay deleted.";
                        if (!window.confirm(`Delete run ${run.id} with its review and pictures? This can't be undone. ${after}`)) return;
                        void act(async () => (await deleteRun(run.id), `Deleted run ${run.id}`));
                      }}>
                      <Trash2 size={12} />
                    </button>
                  ) : null}
                </div>
              </>
            ) : null}
          </div>

          {me.admin && run?.status === "review" ? (
            <details className="rounded-lg border border-[color:var(--border)] p-3">
              <summary className="cursor-pointer font-semibold"><Users size={12} className="mr-1 inline" />Divide between people (admin)</summary>
              <div className="mt-3 flex flex-col gap-2">
                <div className="text-[color:var(--text-muted)]">
                  The buildings waiting for review are cut into west→east strips, so each person gets a compact area. Each reviewer then sees
                  “Assigned to me”, and only they (or an admin) can decide their buildings.
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1">
                  {users.map((u) => (
                    <label key={u.id} className="flex items-center gap-1.5">
                      <input type="checkbox" checked={workers.has(u.id)}
                        onChange={() => setWorkers((w) => { const n = new Set(w); if (n.has(u.id)) n.delete(u.id); else n.add(u.id); return n; })} />
                      {nameOf(u)}
                    </label>
                  ))}
                </div>
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={onlyUnassigned} onChange={() => setOnlyUnassigned(!onlyUnassigned)} />
                  Keep what is already given to someone
                </label>
                <div className="text-[color:var(--text-muted)]">
                  {workers.size ? `${run.pending} waiting ÷ ${workers.size} people ≈ ${Math.ceil(run.pending / workers.size)} each` : "Pick at least one person."}
                </div>
                <div className="flex gap-2">
                  <button className={primary} disabled={busy || !workers.size || !run.pending} onClick={split}>Split evenly</button>
                  <button className={btn} disabled={busy || !people.some((p) => p.workerId && p.pending)} onClick={takeBack}
                    title="Everything still waiting goes back to anyone; decided buildings keep their reviewer">Take back</button>
                </div>
              </div>
            </details>
          ) : null}

          {people.some((p) => p.workerId) ? (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-2">
              {people.map((p) => (
                <div key={p.workerId ?? "none"} className="rounded-md border border-[color:var(--border)] px-2 py-1.5">
                  <div className="font-semibold">{p.workerName ?? "Not given to anyone"}</div>
                  <div className="text-[color:var(--text-muted)]">{p.approved + p.rejected} done · {p.pending} waiting</div>
                </div>
              ))}
              <div className="self-center text-[color:var(--text-muted)]">{waiting} waiting in all</div>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-2">
            {TABS.filter((t) => !t.applied || run?.status === "applied").map((t) => (
              <button key={t.id} className={tab === t.id ? primary : btn} onClick={() => { setTab(t.id); setPage(0); setSelected(new Set()); }}>
                {t.label}{run ? ` (${t.count(run)})` : ""}
              </button>
            ))}
            <select className={input + " ml-auto"} style={{ width: "auto" }} value={assigned} onChange={(e) => { setAssigned(e.target.value); setPage(0); setSelected(new Set()); }}>
              <option value="">Anyone&apos;s</option>
              <option value="me">Assigned to me</option>
              <option value="unassigned">Not given to anyone</option>
              {people.filter((p) => p.workerId && p.workerId !== me.id).map((p) => (
                <option key={p.workerId} value={p.workerId ?? ""}>{p.workerName}</option>
              ))}
            </select>
            <select className={input} style={{ width: "auto" }} value={reason} onChange={(e) => { setReason(e.target.value); setPage(0); }}>
              <option value="">Road and roundabout</option>
              <option value="on_road">On a main road</option>
              <option value="roundabout">Inside a roundabout</option>
            </select>
            <select className={input} style={{ width: "auto" }} value={sort} onChange={(e) => { setSort(e.target.value); setPage(0); }}>
              <option value="-score">Highest score first</option>
              <option value="score">Lowest score first</option>
              <option value="">In order found</option>
            </select>
          </div>

          {canReview && decidable.length ? (
            <div className="flex flex-wrap items-center gap-2">
              <button className={btn} onClick={() => setSelected(selected.size === decidable.length ? new Set() : new Set(decidable.map((r) => r.id)))}>
                {selected.size === decidable.length ? "Select none" : "Select page"}
              </button>
              <span className="text-[color:var(--text-muted)]">{selected.size} selected</span>
              <button className={primary} disabled={busy || !selected.size} onClick={() => review([...selected], "approved")}><Check size={12} /> Remove selected</button>
              <button className={btn} disabled={busy || !selected.size} onClick={() => review([...selected], "rejected")}><X size={12} /> Keep selected</button>
            </div>
          ) : null}

          {run && rows.length ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {rows.map((c) => (
                <Card key={c.id} c={c} run={run} canReview={me.reviewer && mayDecide(c)} selected={selected.has(c.id)} busy={busy}
                  onSelect={() => flip(c.id)} onReview={(s) => review([c.id], s)} />
              ))}
            </div>
          ) : (
            <div className="rounded-lg border border-[color:var(--border)] p-6 text-center text-[color:var(--text-muted)]">Nothing here.</div>
          )}

          {total > PAGE_SIZE ? (
            <div className="flex items-center justify-center gap-2">
              <button className={btn} disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
              <span>Page {page + 1} of {pages} · {total} buildings</span>
              <button className={btn} disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>Next</button>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
