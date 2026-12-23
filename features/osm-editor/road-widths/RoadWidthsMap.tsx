"use client";

import "leaflet/dist/leaflet.css";
import { useEffect, useMemo } from "react";
import L from "leaflet";
import { MapContainer, Polyline, TileLayer, Tooltip, useMap, useMapEvents } from "react-leaflet";
import { API_BASE_URL } from "@/lib/api-config";
import { resolveImagery, resolveTileUrl } from "../lib/imagery";
import type { RoadPiece } from "./api";

export const SOURCE_COLOR = { measured: "#22c55e", estimated: "#f59e0b", none: "#9ca3af" } as const;
export const STATUS_COLOR = { verified: "#0ea5e9", corrected: "#a855f7" } as const;

export function pieceColor(p: RoadPiece) {
  if (p.status === "verified") return STATUS_COLOR.verified;
  if (p.status === "corrected") return STATUS_COLOR.corrected;
  return SOURCE_COLOR[p.source] ?? SOURCE_COLOR.none;
}

function Events({ onView }: { onView: (b: L.LatLngBounds, zoom: number) => void }) {
  const map = useMapEvents({ moveend: () => onView(map.getBounds(), map.getZoom()) });
  useEffect(() => onView(map.getBounds(), map.getZoom()), [map, onView]);
  return null;
}

function FitTo({ roads, token }: { roads: RoadPiece[]; token: number }) {
  const map = useMap();
  useEffect(() => {
    if (!token || roads.length === 0) return;
    const pts = roads.flatMap((r) => r.coords.map(([lon, lat]) => [lat, lon] as [number, number]));
    map.fitBounds(L.latLngBounds(pts), { maxZoom: 17, padding: [30, 30] });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);
  return null;
}

export default function RoadWidthsMap({
  roads, selectedIds, onSelect, onView, fitToken, basemap,
}: {
  basemap: string;
  roads: RoadPiece[];
  selectedIds: Set<string>;
  /** `additive` is true when Shift (or Ctrl/Cmd) was held: add or remove the piece from the group. */
  onSelect: (id: string, additive: boolean) => void;
  onView: (b: L.LatLngBounds, zoom: number) => void;
  fitToken: number;
}) {
  const layer = resolveImagery(basemap, "") ?? resolveImagery("osm", "")!;
  const renderer = useMemo(() => L.canvas({ padding: 0.5, tolerance: 6 }), []);
  return (
    <MapContainer center={[9.02, 38.75]} zoom={13} preferCanvas renderer={renderer} className="h-full w-full" zoomControl>
      <TileLayer key={layer.id} attribution={layer.attribution} url={resolveTileUrl(layer, API_BASE_URL)} subdomains={layer.subdomains ?? "abc"} maxZoom={layer.maxZoom} />
      <Events onView={onView} />
      <FitTo roads={roads} token={fitToken} />
      {roads.map((r) => {
        const sel = selectedIds.has(r.id);
        return (
          <Polyline
            key={r.id + (sel ? "-s" : "")}
            positions={r.coords.map(([lon, lat]) => [lat, lon] as [number, number])}
            pathOptions={{ color: sel ? "#e11d48" : pieceColor(r), weight: sel ? 8 : r.widthM ? Math.min(7, 2 + r.widthM / 4) : 3, opacity: sel ? 1 : 0.85 }}
            eventHandlers={{ click: (e) => { const o = e.originalEvent; onSelect(r.id, !!(o && (o.shiftKey || o.ctrlKey || o.metaKey))); } }}
          >
            <Tooltip sticky>
              {r.name || r.highway} · {r.widthM != null ? `${r.widthM} m` : "no width"}
              {r.lanes != null ? ` · ${r.lanes} lanes` : ""}
            </Tooltip>
          </Polyline>
        );
      })}
    </MapContainer>
  );
}
