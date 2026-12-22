"use client";

// Road widths in the map editor — state for the "Road widths" panel + map layer.
//
// Your share of road pieces (handed out on /osm-editor/road-widths) is loaded and drawn over the map. Pick a
// piece, check its width/lanes against the imagery, then Save or "It's right"; each is saved straight to
// PlaceForge's road_width_segment table, so nothing waits for the OSM changeset.

import { useCallback, useEffect, useMemo, useState } from "react";
import { fetchCurrentAdmin } from "@/features/verification/verification-queue/api";
import { listRoads, resetRoad, saveRoad, type RoadPiece, type SaveBody } from "../road-widths/api";
import type { Bounds } from "./location";

export type RoadScope = "me" | "all" | "unassigned";
export type RoadShow = "todo" | "all";

const MAX = 6000;

export const ROAD_COLOR = { measured: "#22c55e", estimated: "#f59e0b", none: "#9ca3af", verified: "#0ea5e9", corrected: "#a855f7" } as const;

export function roadColor(p: RoadPiece): string {
  if (p.status === "verified") return ROAD_COLOR.verified;
  if (p.status === "corrected") return ROAD_COLOR.corrected;
  return ROAD_COLOR[p.source] ?? ROAD_COLOR.none;
}

export function roadMiddle(p: RoadPiece): { lat: number; lon: number } {
  const c = p.coords[Math.floor(p.coords.length / 2)] ?? p.coords[0] ?? [0, 0];
  return { lat: c[1], lon: c[0] };
}

function metres(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const dLat = (b.lat - a.lat) * 111_320;
  const dLon = (b.lon - a.lon) * 111_320 * Math.cos((a.lat * Math.PI) / 180);
  return Math.hypot(dLat, dLon);
}

export function useRoadWidths() {
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState<RoadScope>("me");
  const [show, setShow] = useState<RoadShow>("todo");
  const [pick, setPick] = useState(true); // true: clicking a road selects its piece; false: the map behaves as usual
  const [bounds, setBounds] = useState<Bounds | null>(null);
  const [pieces, setPieces] = useState<RoadPiece[]>([]);
  const [total, setTotal] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!open) return;
    void fetchCurrentAdmin()
      .then((m) => setIsAdmin(m?.permissionLevel === "ADMIN"))
      .catch(() => setIsAdmin(false));
  }, [open]);

  // "My roads" is your whole share (so Next can walk all of it); the other scopes load what is in view.
  const wholeList = scope === "me";
  const bbox = useMemo<[number, number, number, number] | null>(
    () => (bounds ? [bounds.minLon, bounds.minLat, bounds.maxLon, bounds.maxLat] : null),
    [bounds],
  );
  const bboxKey = bbox ? bbox.map((n) => n.toFixed(3)).join(",") : "";
  useEffect(() => {
    if (!open) return;
    if (!wholeList && !bbox) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setPieces([]);
      return;
    }
    const ac = new AbortController();
    const timer = setTimeout(() => {
      setLoading(true);
      setError(null);
      listRoads({ bbox: wholeList ? undefined : (bbox ?? undefined), assigned: scope === "all" ? "" : scope, limit: MAX }, ac.signal)
        .then((r) => {
          setPieces(r.data);
          setTotal(r.total);
        })
        .catch((e) => {
          if (e instanceof Error && e.name === "AbortError") return;
          setError(e instanceof Error ? e.message : "Could not load roads");
        })
        .finally(() => {
          if (!ac.signal.aborted) setLoading(false);
        });
    }, 300);
    return () => {
      clearTimeout(timer);
      ac.abort();
    };
    // bbox is read through bboxKey so small floating-point jitter does not reload.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, scope, wholeList, bboxKey, reloadKey]);

  const visible = useMemo(() => (show === "todo" ? pieces.filter((p) => p.status === "unreviewed") : pieces), [pieces, show]);
  const byId = useMemo(() => new Map(pieces.map((p) => [p.id, p])), [pieces]);
  const selected = selectedId ? (byId.get(selectedId) ?? null) : null;
  const done = useMemo(() => pieces.filter((p) => p.status !== "unreviewed").length, [pieces]);

  const replace = useCallback((p: RoadPiece) => setPieces((cur) => cur.map((x) => (x.id === p.id ? p : x))), []);

  // The nearest piece still to do (to the selected one, else to `from`), skipping `selectedId`.
  const nextTodo = useCallback(
    (from?: { lat: number; lon: number }): RoadPiece | null => {
      const origin = (selectedId ? byId.get(selectedId) : null) ? roadMiddle(byId.get(selectedId!)!) : from;
      let best: RoadPiece | null = null;
      let bestD = Infinity;
      for (const p of pieces) {
        if (p.status !== "unreviewed" || p.id === selectedId || p.coords.length === 0) continue;
        const d = origin ? metres(origin, roadMiddle(p)) : 0;
        if (d < bestD) {
          best = p;
          bestD = d;
        }
      }
      return best;
    },
    [pieces, byId, selectedId],
  );

  const save = useCallback(
    async (id: string, body: SaveBody): Promise<RoadPiece> => {
      const r = await saveRoad(id, body);
      replace(r.segment);
      if (r.changed > 1) setReloadKey((k) => k + 1); // "whole way" changed other pieces too
      return r.segment;
    },
    [replace],
  );
  const reset = useCallback(
    async (id: string) => {
      const r = await resetRoad(id);
      replace(r.segment);
    },
    [replace],
  );
  const reload = useCallback(() => setReloadKey((k) => k + 1), []);

  return {
    open, setOpen, scope, setScope, show, setShow, pick, setPick,
    setBounds, pieces, visible, total, byId, selectedId, setSelectedId, selected, done,
    loading, error, setError, isAdmin, nextTodo, save, reset, reload, wholeList,
  };
}

export type RoadWidthsStore = ReturnType<typeof useRoadWidths>;
