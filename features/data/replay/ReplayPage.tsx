"use client";

import { useRef, useState } from "react";
import { Play, Square } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { GlassCard } from "@/features/shared/GlassCard";

import { applyCluster, discoverClusters } from "./api";
import type { ApplyClusterResponse, Cluster, ClusterEdge, ReplaySelection } from "./types";

type Mode = "ids" | "bbox";

const num = (v: string) => (v.trim() === "" ? undefined : Number(v));
const edgeKey = (e: ClusterEdge) => `${Math.min(e.a, e.b)}-${Math.max(e.a, e.b)}`;

/** Merge a batch's clusters into the accumulated list; clusters that share a member become one. */
function unionClusters(existing: Cluster[], incoming: Cluster[]): Cluster[] {
  let all = [...existing];
  for (const inc of incoming) {
    const ids = new Set(inc.members.map((m) => m.id));
    const touching = all.filter((c) => c.members.some((m) => ids.has(m.id)));
    all = all.filter((c) => !touching.includes(c));
    const members = new Map<number, Cluster["members"][number]>();
    const edges = new Map<string, ClusterEdge>();
    for (const c of [...touching, inc]) {
      c.members.forEach((m) => members.set(m.id, m));
      c.edges.forEach((e) => edges.set(edgeKey(e), e));
    }
    const ms = [...members.values()].sort((a, b) => a.id - b.id);
    const es = [...edges.values()];
    const autoEdges = es.filter((e) => e.decision === "auto_merge").length;
    all.push({
      id: ms[0].id,
      members: ms,
      edges: es,
      autoEdges,
      queueEdges: es.length - autoEdges,
      fullyAuto: es.length === autoEdges,
    });
  }
  return all.sort(
    (a, b) =>
      Number(b.fullyAuto) - Number(a.fullyAuto) || b.members.length - a.members.length || a.id - b.id,
  );
}

export default function ReplayPage() {
  const [mode, setMode] = useState<Mode>("bbox");
  const [idFrom, setIdFrom] = useState("");
  const [idTo, setIdTo] = useState("");
  const [bbox, setBbox] = useState(["", "", "", ""]);

  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState({ checked: 0, errors: 0 });
  const [clusters, setClusters] = useState<Cluster[]>([]);
  const [error, setError] = useState<string | null>(null);
  const stopRef = useRef(false);

  // Per-cluster preview / outcome, keyed by cluster id.
  const [previews, setPreviews] = useState<Record<number, ApplyClusterResponse>>({});
  const [busy, setBusy] = useState<number | null>(null);

  function buildSelection(): ReplaySelection | null {
    if (mode === "ids") {
      const from = num(idFrom);
      const to = num(idTo);
      if (from === undefined || to === undefined || Number.isNaN(from) || Number.isNaN(to) || from > to) return null;
      return { idFrom: from, idTo: to };
    }
    const b = bbox.map(num);
    if (b.some((v) => v === undefined || Number.isNaN(v))) return null;
    return { bbox: b as [number, number, number, number] };
  }

  async function scan() {
    const selection = buildSelection();
    if (!selection) {
      setError("Fill in a valid selection first.");
      return;
    }
    stopRef.current = false;
    setScanning(true);
    setError(null);
    setClusters([]);
    setPreviews({});
    setProgress({ checked: 0, errors: 0 });
    try {
      let afterId: number | undefined;
      let acc: Cluster[] = [];
      let checked = 0;
      let errors = 0;
      for (;;) {
        const res = await discoverClusters({ selection, afterId });
        checked += res.checked;
        errors += res.errors;
        acc = unionClusters(acc, res.clusters);
        setClusters(acc);
        setProgress({ checked, errors });
        if (res.stopped) setError(`Scan stopped: ${res.stopped}`);
        if (res.nextAfterId == null || res.stopped || stopRef.current) break;
        afterId = res.nextAfterId;
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Scan failed");
    } finally {
      setScanning(false);
    }
  }

  async function run(c: Cluster, dryRun: boolean) {
    setBusy(c.id);
    setError(null);
    try {
      const res = await applyCluster(
        c.members.map((m) => m.id),
        dryRun,
      );
      setPreviews((p) => ({ ...p, [c.id]: res }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Cluster replay failed");
    } finally {
      setBusy(null);
    }
  }

  const input = "w-full rounded-md border bg-transparent px-3 py-2 text-sm";
  const nameOf = (c: Cluster, id: number) => c.members.find((m) => m.id === id)?.name ?? String(id);

  return (
    <div className="space-y-6">
      <GlassCard>
        <CardHeader>
          <CardTitle>Replay duplicate check</CardTitle>
          <p className="text-sm text-muted-foreground">
            Scan a slice of existing places for clusters of likely duplicates, then pick which cluster to
            rerun. Each cluster is previewed first (nothing changes); you confirm to merge it into one
            surviving place. Pairs that don&apos;t meet the auto-merge policy go to the review queue.
          </p>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex gap-2">
            {(["bbox", "ids"] as Mode[]).map((m) => (
              <button
                key={m}
                onClick={() => setMode(m)}
                className={`rounded-md border px-3 py-1.5 text-sm ${mode === m ? "bg-primary text-primary-foreground" : ""}`}
              >
                {m === "ids" ? "ID range" : "Bounding box"}
              </button>
            ))}
          </div>

          {mode === "ids" ? (
            <div className="grid grid-cols-2 gap-3">
              <input className={input} placeholder="From place ID" value={idFrom} onChange={(e) => setIdFrom(e.target.value)} />
              <input className={input} placeholder="To place ID" value={idTo} onChange={(e) => setIdTo(e.target.value)} />
            </div>
          ) : (
            <div className="grid grid-cols-4 gap-3">
              {["Min lng", "Min lat", "Max lng", "Max lat"].map((label, i) => (
                <input
                  key={label}
                  className={input}
                  placeholder={label}
                  value={bbox[i]}
                  onChange={(e) => setBbox(bbox.map((v, j) => (j === i ? e.target.value : v)))}
                />
              ))}
            </div>
          )}

          <div className="flex items-center gap-3">
            <button
              onClick={scan}
              disabled={scanning}
              className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground disabled:opacity-50"
            >
              <Play className="h-4 w-4" />
              {scanning ? "Scanning…" : "Scan for clusters"}
            </button>
            {scanning && (
              <button
                onClick={() => (stopRef.current = true)}
                className="inline-flex items-center gap-2 rounded-md border px-3 py-2 text-sm"
              >
                <Square className="h-4 w-4" /> Stop after this batch
              </button>
            )}
            {(scanning || progress.checked > 0) && (
              <span className="text-sm text-muted-foreground">
                {progress.checked} places checked, {clusters.length} clusters
                {progress.errors > 0 && `, ${progress.errors} GeoValidate errors`}
              </span>
            )}
          </div>

          {error && <p className="text-sm text-red-500">{error}</p>}
        </CardContent>
      </GlassCard>

      {clusters.map((c) => {
        const pv = previews[c.id];
        return (
          <GlassCard key={c.id}>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                Cluster #{c.id} · {c.members.length} places
                <Badge>{c.fullyAuto ? "safe to merge" : "needs review"}</Badge>
              </CardTitle>
              <p className="text-xs text-muted-foreground">
                {c.autoEdges} pairs meet the auto-merge policy, {c.queueEdges} don&apos;t
              </p>
            </CardHeader>
            <CardContent className="space-y-3">
              <ul className="text-sm">
                {c.members.map((m) => (
                  <li key={m.id}>
                    <span className="font-mono text-xs text-muted-foreground">{m.id}</span> {m.name}
                    <span className="text-xs text-muted-foreground">
                      {" "}
                      · {m.lat.toFixed(5)}, {m.lng.toFixed(5)}
                    </span>
                  </li>
                ))}
              </ul>

              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-muted-foreground">
                    <th>Pair</th><th>Score</th><th>Distance</th><th>Decision</th><th>Why</th>
                  </tr>
                </thead>
                <tbody>
                  {c.edges.map((e) => (
                    <tr key={edgeKey(e)}>
                      <td>{e.a} ↔ {e.b}</td>
                      <td>{e.score.toFixed(0)}</td>
                      <td>{e.distanceM == null ? "—" : `${e.distanceM.toFixed(1)} m`}</td>
                      <td><Badge>{e.decision}</Badge></td>
                      <td className="text-muted-foreground">{e.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {pv && (
                <div className="rounded-md border p-3 text-sm">
                  {pv.dryRun ? (
                    <>
                      <p className="font-medium">Preview (nothing changed)</p>
                      {pv.merges.length === 0 ? (
                        <p className="text-muted-foreground">No pair meets the auto-merge policy.</p>
                      ) : (
                        <ul>
                          {pv.merges.map((m) => (
                            <li key={m.loser}>
                              merge {m.loser} ({nameOf(c, m.loser)}) into {m.winner} ({nameOf(c, m.winner)}) · score {m.score.toFixed(0)}
                            </li>
                          ))}
                        </ul>
                      )}
                      {pv.queued.length > 0 && (
                        <p className="mt-1 text-muted-foreground">
                          {pv.queued.length} pair(s) would go to the review queue instead.
                        </p>
                      )}
                    </>
                  ) : (
                    <>
                      <p className="font-medium">
                        Merged {pv.merged} place(s). {pv.remaining.length} of {c.members.length} still active
                        {pv.queued.length > 0 && `, ${pv.queued.length} pair(s) sent to the review queue`}.
                      </p>
                      <ul className="text-muted-foreground">
                        {pv.merges.map((m) => (
                          <li key={m.loser}>{m.loser} merged into {m.winner}</li>
                        ))}
                      </ul>
                    </>
                  )}
                </div>
              )}

              <div className="flex gap-2">
                <button
                  onClick={() => run(c, true)}
                  disabled={busy === c.id}
                  className="rounded-md border px-3 py-1.5 text-sm disabled:opacity-50"
                >
                  {busy === c.id ? "Working…" : "Preview"}
                </button>
                {pv?.dryRun && pv.merges.length > 0 && (
                  <button
                    onClick={() => run(c, false)}
                    disabled={busy === c.id}
                    className="rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground disabled:opacity-50"
                  >
                    Confirm and merge this cluster
                  </button>
                )}
              </div>
            </CardContent>
          </GlassCard>
        );
      })}

      {!scanning && progress.checked > 0 && clusters.length === 0 && (
        <p className="text-sm text-muted-foreground">No duplicate clusters found in this selection.</p>
      )}
    </div>
  );
}
