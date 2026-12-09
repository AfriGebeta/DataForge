"use client";

// Building cleanup — fake buildings on main roads and inside roundabouts, found in the map tiles by
// PlaceForge's scripts/building_cleanup and checked against the satellite picture. Each has a score
// (0-100, how sure the scanner is that it is fake). PlaceForge approves the ones at or above the run's
// auto-approve score; a reviewer looks at the before/after pictures of the rest and approves the
// removal or rejects it (the building is real). The script then removes the approved ones from the tiles.

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Check, Download, MapPin, RotateCcw, Trash2, X } from "lucide-react";
import { fetchCurrentAdmin } from "@/features/verification/verification-queue/api";
import { formatMapParam } from "../lib/location";
import {
  candidateImageUrl, deleteRun, downloadRemovals, listCandidates, listRuns, markApplied, reviewCandidates,
  type CandidateStatus, type CleanupCandidate, type CleanupRun,
} from "./api";

const PAGE_SIZE = 24;
const REVIEWERS = new Set(["ADMIN", "DATA_REVIEWER", "DATA_VALIDATOR"]);

const input =
  "rounded-md border border-[color:var(--border)] bg-[color:var(--surface-1)] px-2.5 py-1.5 text-[12px] text-[color:var(--text-primary)] outline-none focus:border-[color:var(--orange-400)]/50";
const btn =
  "inline-flex items-center justify-center gap-1.5 rounded-lg border border-[color:var(--border)] bg-[color:var(--surface-2)] px-3 py-1.5 text-[12px] font-medium text-[color:var(--text-primary)] transition hover:bg-[color:var(--surface-3)] disabled:opacity-40";
const primary = btn + " !bg-[color:var(--orange-400)]/20";

const TABS: { id: string; label: string; status: CandidateStatus[]; count: (r: CleanupRun) => number }[] = [
  { id: "pending", label: "To review", status: ["pending"], count: (r) => r.pending },
  { id: "auto", label: "Approved automatically", status: ["auto_approved"], count: (r) => r.autoApproved },
  { id: "approved", label: "Approved by a person", status: ["approved"], count: (r) => r.approved },
  { id: "rejected", label: "Rejected (kept)", status: ["rejected"], count: (r) => r.rejected },
  { id: "all", label: "All", status: [], count: (r) => r.autoApproved + r.pending + r.approved + r.rejected },
];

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
        <span className="text-[color:var(--text-muted)]">{c.layer === "3d" ? "3D layer" : "flat layer"}</span>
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
      </div>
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
  const [me, setMe] = useState<{ admin: boolean; reviewer: boolean } | null>(null);
  const [runs, setRuns] = useState<CleanupRun[]>([]);
  const [runId, setRunId] = useState<number | null>(null);
  const [tab, setTab] = useState("pending");
  const [reason, setReason] = useState("");
  const [sort, setSort] = useState("-score");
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
      .then((m) => setMe({ admin: m?.permissionLevel === "ADMIN", reviewer: REVIEWERS.has(m?.permissionLevel ?? "") }))
      .catch(() => setMe({ admin: false, reviewer: false }));
  }, []);

  useEffect(() => {
    void listRuns()
      .then((r) => {
        setRuns(r);
        setRunId((cur) => (cur && r.some((x) => x.id === cur) ? cur : r[0]?.id ?? null));
      })
      .catch((e) => setMsg(e instanceof Error ? e.message : "Load failed"));
  }, [reloadKey]);

  const run = runs.find((r) => r.id === runId) ?? null;
  const status = TABS.find((t) => t.id === tab)?.status ?? [];
  const statusKey = status.join(",");

  useEffect(() => {
    if (!runId) return;
    void listCandidates(runId, { status: statusKey ? (statusKey.split(",") as CandidateStatus[]) : [], reason, sort, limit: PAGE_SIZE, offset: page * PAGE_SIZE })
      .then((r) => {
        setRows(r.items);
        setTotal(r.total);
      })
      .catch((e) => setMsg(e instanceof Error ? e.message : "Load failed"));
  }, [runId, statusKey, reason, sort, page, reloadKey]);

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
      return `${r.updated} ${s === "approved" ? "marked for removal" : s === "rejected" ? "kept" : "back to review"}`;
    });

  const flip = (id: number) => setSelected((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return n;
  });

  if (!me) return null;
  const canReview = me.reviewer && run?.status === "review";
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-4 p-6 text-[12px] text-[color:var(--text-primary)]">
      <div>
        <h1 className="text-lg font-semibold">Building cleanup</h1>
        <p className="text-[color:var(--text-muted)]">
          Fake buildings on main roads and in roundabouts, checked against the satellite picture. A score of {run?.autoApproveScore ?? 80} or more is
          approved automatically; compare the pictures of the others and choose <b>Remove</b> (it is not a real building) or <b>Keep</b>.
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
                  Run {r.id}{r.area ? ` · ${r.area}` : ""} · {r.createdAt.slice(0, 10)}{r.status === "applied" ? " · applied" : ""}
                </option>
              ))}
            </select>
            {run ? (
              <>
                <span><b>{run.autoApproved}</b> automatic</span>
                <span><b>{run.pending}</b> to review</span>
                <span><b>{run.approved}</b> approved</span>
                <span><b>{run.rejected}</b> kept</span>
                <span className="text-[color:var(--text-muted)]">
                  {run.status === "applied" ? `applied to the tiles ${run.appliedAt?.slice(0, 10) ?? ""}${run.appliedByName ? ` by ${run.appliedByName}` : ""}` : "in review"}
                  {run.createdByName ? ` · uploaded by ${run.createdByName}` : ""}
                </span>
                <div className="ml-auto flex gap-1.5">
                  <button className={btn} disabled={busy} onClick={() => act(async () => (await downloadRemovals(run.id), "Downloaded"))} title="Everything that will be removed (automatic + approved), for the apply script">
                    <Download size={12} /> Removals
                  </button>
                  {me.admin && run.status === "review" ? (
                    <button className={btn} disabled={busy} title="Use after the script has removed them from the tiles"
                      onClick={() => {
                        if (run.pending > 0 && !window.confirm(`${run.pending} still wait for review; they will stay in the tiles. Mark the run as applied anyway?`)) return;
                        void act(async () => (await markApplied(run.id, run.pending > 0), `Run ${run.id} marked as applied`));
                      }}>
                      Mark applied
                    </button>
                  ) : null}
                  {me.admin ? (
                    <button className={btn} disabled={busy}
                      onClick={() => {
                        if (!window.confirm(`Delete run ${run.id} with all its buildings, reviews and pictures? This can't be undone.`)) return;
                        void act(async () => (await deleteRun(run.id), `Deleted run ${run.id}`));
                      }}>
                      <Trash2 size={12} />
                    </button>
                  ) : null}
                </div>
              </>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {TABS.map((t) => (
              <button key={t.id} className={tab === t.id ? primary : btn} onClick={() => { setTab(t.id); setPage(0); setSelected(new Set()); }}>
                {t.label}{run ? ` (${t.count(run)})` : ""}
              </button>
            ))}
            <select className={input + " ml-auto"} style={{ width: "auto" }} value={reason} onChange={(e) => { setReason(e.target.value); setPage(0); }}>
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

          {canReview && rows.length ? (
            <div className="flex flex-wrap items-center gap-2">
              <button className={btn} onClick={() => setSelected(selected.size === rows.length ? new Set() : new Set(rows.map((r) => r.id)))}>
                {selected.size === rows.length ? "Select none" : "Select page"}
              </button>
              <span className="text-[color:var(--text-muted)]">{selected.size} selected</span>
              <button className={primary} disabled={busy || !selected.size} onClick={() => review([...selected], "approved")}><Check size={12} /> Remove selected</button>
              <button className={btn} disabled={busy || !selected.size} onClick={() => review([...selected], "rejected")}><X size={12} /> Keep selected</button>
            </div>
          ) : null}

          {run && rows.length ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {rows.map((c) => (
                <Card key={c.id} c={c} run={run} canReview={me.reviewer} selected={selected.has(c.id)} busy={busy}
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
