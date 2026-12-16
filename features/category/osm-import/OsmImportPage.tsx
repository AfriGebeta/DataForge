"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Progress } from "@/components/ui/progress";
import { GlassCard } from "@/features/shared/GlassCard";
import {
  cancelOsmImport,
  fetchOsmImport,
  setMapSource,
  startOsmImport,
  type MapSource,
  type OsmImportStatus,
} from "./api";

const MAP_SOURCES: { value: MapSource; label: string }[] = [
  { value: "osm", label: "OSM only (Forge places are not drawn)" },
  { value: "both", label: "OSM and Forge (imported points are not drawn twice)" },
  { value: "forge", label: "Forge only (places awaiting review and unnamed OSM points disappear)" },
];

export default function OsmImportPage() {
  const [status, setStatus] = useState<OsmImportStatus | null>(null);
  const [limit, setLimit] = useState("500");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setStatus(await fetchOsmImport());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load the import status.");
    }
  }, []);

  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    return () => clearTimeout(first);
  }, [load]);

  const running = !!status?.running;
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => void load(), 2_000);
    return () => clearInterval(timer);
  }, [running, load]);

  const run = async (action: () => Promise<string>) => {
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      setFeedback(await action());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The request failed.");
    } finally {
      await load();
      setBusy(false);
    }
  };

  const onImport = () => {
    if (!status) return;
    const n = limit.trim() === "" ? 0 : Number(limit);
    if (!Number.isInteger(n) || n < 0) {
      setError("Enter a whole number, or leave the box empty to import everything.");
      return;
    }
    const count = n === 0 ? status.pending : Math.min(n, status.pending);
    const ok = window.confirm(
      `Import ${count} OSM points of interest into Forge?\n\nClear duplicates are merged automatically and doubtful ones go to the review queue. This cannot be undone from here.`,
    );
    if (!ok) return;
    void run(async () => {
      await startOsmImport(n);
      return "Import started.";
    });
  };

  const onMapSource = (source: MapSource) => {
    if (!window.confirm(`Change the map's points of interest to "${source}"? It applies at the next tile build.`)) return;
    void run(async () => {
      await setMapSource(source);
      return "Saved. It applies at the next tile build.";
    });
  };

  const job = status?.job;

  return (
    <div className="category-structure-page">
      <div className="page-header">
        <h2>Import OSM POIs</h2>
        <p>Turns the named points of interest in the map data into Forge places.</p>
      </div>

      {feedback ? <div className="category-feedback">{feedback}</div> : null}
      {error ? <div className="category-inline-error">{error}</div> : null}
      {status && !status.duplicateCheckOk ? (
        <div className="category-inline-error">
          GeoValidate is not reachable, so importing is off. {status.duplicateCheckError}
        </div>
      ) : null}

      <GlassCard flat className="card">
        <div style={{ padding: 16, display: "grid", gap: 12 }}>
          <div>
            {status ? `${status.pending} waiting · ${status.imported} imported` : "Loading…"}
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <label htmlFor="osm-limit">How many (empty = all)</label>
            <input
              id="osm-limit"
              type="number"
              min={1}
              value={limit}
              onChange={(e) => setLimit(e.target.value)}
              style={{ width: 120 }}
            />
            <button
              type="button"
              className="btn sm"
              onClick={onImport}
              disabled={busy || running || !status?.duplicateCheckOk || !status.pending}
            >
              <i className="ti ti-database-import" />
              {running ? "Importing…" : "Import"}
            </button>
            {running && job ? (
              <button
                type="button"
                className="btn sm"
                onClick={() =>
                  void run(async () => {
                    await cancelOsmImport(job.id);
                    return "Stopping the import.";
                  })
                }
              >
                Stop
              </button>
            ) : null}
          </div>
          {job ? (
            <div style={{ display: "grid", gap: 6 }}>
              <div>
                {running ? "Running" : job.status === "RUNNING" ? "Interrupted (the server restarted)" : `Last run ${job.status.toLowerCase()}`}
                {" · "}
                {job.processed_records} / {job.total_records} processed
                {running ? ` · ${status?.processing ?? 0} processing now` : ""}
                {" · "}
                {job.committed_records} saved · {job.failed_records} failed
                {Object.entries(job.decision_counts).map(([k, v]) => ` · ${k.toLowerCase()} ${v}`)}
              </div>
              <Progress value={job.total_records ? Math.round((job.processed_records / job.total_records) * 100) : 0} />
            </div>
          ) : null}
        </div>
      </GlassCard>

      <GlassCard flat className="card">
        <div style={{ padding: 16 }}>
          {status?.unmatched.length ?? 0} OSM types have no category yet.{" "}
          <Link href="/verification/unmatched-categories">Open Unmatched Categories</Link>
        </div>
      </GlassCard>

      <GlassCard flat className="card">
        <div style={{ padding: 16, display: "grid", gap: 8 }}>
          <strong>Map</strong>
          <label htmlFor="map-source">Points of interest come from</label>
          <select
            id="map-source"
            value={status?.mapSource ?? "osm"}
            disabled={busy || !status}
            onChange={(e) => onMapSource(e.target.value as MapSource)}
          >
            {MAP_SOURCES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
          <div>
            {status?.rebuildHours
              ? `Changes reach the map at the next scheduled tile build (every ${status.rebuildHours} h).`
              : "Scheduled tile builds are off. Set an interval in System → Settings, or press Sync tile in the map editor."}
          </div>
        </div>
      </GlassCard>
    </div>
  );
}
