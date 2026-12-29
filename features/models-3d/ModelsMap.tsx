"use client";

import "leaflet/dist/leaflet.css";
import { useEffect, useMemo } from "react";
import L from "leaflet";
import { CircleMarker, MapContainer, Marker, Polygon, TileLayer, Tooltip, useMap, useMapEvents } from "react-leaflet";
import { API_BASE_URL } from "@/lib/api-config";
import { resolveImagery, resolveTileUrl } from "@/features/osm-editor/lib/imagery";
import type { Ring } from "./lib/prepare";
import { STATUS_COLOR } from "./colors";


export interface MapModel {
  id: string;
  name: string;
  status: keyof typeof STATUS_COLOR;
  lng: number;
  lat: number;
  rings: Ring[];
}

const pin = L.divIcon({
  className: "",
  html: '<div style="width:18px;height:18px;border-radius:50%;background:#e11d48;border:3px solid white;box-shadow:0 0 0 1px #0006;cursor:move"></div>',
  iconSize: [18, 18],
  iconAnchor: [9, 9],
});

const latlngs = (rings: Ring[]) => rings.map((r) => r.map(([lng, lat]) => [lat, lng] as [number, number]));

function Events({ placing, onPlace }: { placing: boolean; onPlace: (lng: number, lat: number) => void }) {
  const map = useMapEvents({
    click: (e) => {
      if (placing) onPlace(e.latlng.lng, e.latlng.lat);
    },
  });
  useEffect(() => {
    map.getContainer().style.cursor = placing ? "crosshair" : "";
  }, [map, placing]);
  return null;
}

/** Leaflet needs telling when its box changes size (the side panel opens and closes). */
function KeepSize() {
  const map = useMap();
  useEffect(() => {
    const ro = new ResizeObserver(() => map.invalidateSize({ pan: false }));
    ro.observe(map.getContainer());
    return () => ro.disconnect();
  }, [map]);
  return null;
}

/** Fly to a spot whenever `token` changes. */
function FlyTo({ to, token }: { to: { lng: number; lat: number; rings?: Ring[] } | null; token: number }) {
  const map = useMap();
  useEffect(() => {
    if (!token || !to) return;
    const pts = (to.rings ?? []).flat().map(([lng, lat]) => [lat, lng] as [number, number]);
    if (pts.length > 2) map.fitBounds(L.latLngBounds(pts), { maxZoom: 19, padding: [60, 60] });
    else map.setView([to.lat, to.lng], Math.max(map.getZoom(), 18));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);
  return null;
}

export default function ModelsMap({
  basemap, models, selectedId, editing, placing, flyTo, flyToken, onSelect, onPlace, onMove,
}: {
  basemap: string;
  models: MapModel[];
  selectedId: string | null;
  /** The model being edited, drawn where it would go (may not be saved yet). */
  editing: { lng: number; lat: number; rings: Ring[] } | null;
  placing: boolean;
  flyTo: { lng: number; lat: number; rings?: Ring[] } | null;
  flyToken: number;
  onSelect: (id: string) => void;
  onPlace: (lng: number, lat: number) => void;
  onMove: (lng: number, lat: number) => void;
}) {
  const layer = resolveImagery(basemap, "") ?? resolveImagery("esri-satellite", "")!;
  const renderer = useMemo(() => L.canvas({ padding: 0.5, tolerance: 4 }), []);
  return (
    <MapContainer center={[9.02, 38.76]} zoom={14} maxZoom={21} preferCanvas renderer={renderer} className="h-full w-full" zoomControl>
      <TileLayer key={layer.id} attribution={layer.attribution} url={resolveTileUrl(layer, API_BASE_URL)} subdomains={layer.subdomains ?? "abc"} maxZoom={21} maxNativeZoom={layer.maxZoom} />
      <KeepSize />
      <Events placing={placing} onPlace={onPlace} />
      <FlyTo to={flyTo} token={flyToken} />
      {models.map((m) =>
        m.id === selectedId && editing ? null : m.rings.length ? (
          <Polygon
            key={`${m.id}-${m.status}-${m.lng}-${m.lat}-${m.rings.length}`}
            positions={latlngs(m.rings)}
            pathOptions={{ color: STATUS_COLOR[m.status], weight: m.id === selectedId ? 3 : 1.5, fillOpacity: m.id === selectedId ? 0.35 : 0.18, dashArray: m.status === "draft" ? "4 3" : undefined }}
            eventHandlers={{ click: () => !placing && onSelect(m.id) }}
          >
            <Tooltip sticky>{m.name || m.id}</Tooltip>
          </Polygon>
        ) : (
          <CircleMarker key={m.id} center={[m.lat, m.lng]} radius={5} pathOptions={{ color: STATUS_COLOR[m.status], weight: 2 }}
            eventHandlers={{ click: () => !placing && onSelect(m.id) }}>
            <Tooltip>{m.name || m.id}</Tooltip>
          </CircleMarker>
        ),
      )}
      {editing && (
        <>
          {editing.rings.length > 0 && (
            <Polygon positions={latlngs(editing.rings)} pathOptions={{ color: "#e11d48", weight: 2.5, fillOpacity: 0.25 }} interactive={false} />
          )}
          <Marker
            position={[editing.lat, editing.lng]}
            icon={pin}
            draggable
            eventHandlers={{ drag: (e) => { const p = (e.target as L.Marker).getLatLng(); onMove(p.lng, p.lat); } }}
          >
            <Tooltip direction="top" offset={[0, -10]}>Drag to move</Tooltip>
          </Marker>
        </>
      )}
    </MapContainer>
  );
}
