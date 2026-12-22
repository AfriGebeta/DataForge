"use client";

// Draws the road-width pieces (your share) over the map editor, inside <MapContainer>. While "Pick roads" is
// on, clicking a piece selects it; with it off the pieces are non-interactive so the editor's own roads can
// be selected and reshaped as usual. Imperative Leaflet, like TasksLayer.

import { useEffect, useRef, useState } from "react";
import { useMap } from "react-leaflet";
import L from "leaflet";
import type { EditorStore } from "./useEditorStore";
import { roadColor } from "./lib/roadWidths";

const MIN_ZOOM = 14; // in-view scopes load nothing when zoomed further out than this
const PANE = "road-widths";

export default function RoadWidthsLayer({ store }: { store: EditorStore }) {
  const map = useMap();
  const rw = store.roadWidths;
  const baseRef = useRef<L.LayerGroup | null>(null);
  const selRef = useRef<L.LayerGroup | null>(null);
  const [view, setView] = useState(0);

  useEffect(() => {
    const bump = () => setView((v) => v + 1);
    map.on("moveend zoomend", bump);
    return () => void map.off("moveend zoomend", bump);
  }, [map]);

  useEffect(() => {
    const pane = map.getPane(PANE) ?? map.createPane(PANE);
    pane.style.zIndex = "450"; // above the editor's roads so a piece can be picked
    const base = L.layerGroup().addTo(map);
    const sel = L.layerGroup().addTo(map);
    baseRef.current = base;
    selRef.current = sel;
    return () => {
      base.remove();
      sel.remove();
    };
  }, [map]);

  const { open, setBounds, visible, pick, selectedId, setSelectedId, byId } = rw;

  useEffect(() => {
    if (!open) return;
    if (map.getZoom() < MIN_ZOOM) {
      setBounds(null);
      return;
    }
    const b = map.getBounds().pad(0.1);
    setBounds({ minLat: b.getSouth(), minLon: b.getWest(), maxLat: b.getNorth(), maxLon: b.getEast() });
  }, [map, view, open, setBounds]);

  useEffect(() => {
    const g = baseRef.current;
    if (!g) return;
    g.clearLayers();
    if (!open) return;
    const renderer = L.canvas({ pane: PANE, padding: 0.5, tolerance: 6 });
    for (const r of visible) {
      if (r.id === selectedId || r.coords.length < 2) continue;
      const line = L.polyline(
        r.coords.map(([lon, lat]) => [lat, lon] as L.LatLngTuple),
        { pane: PANE, renderer, interactive: pick, bubblingMouseEvents: false, color: roadColor(r), weight: r.widthM ? Math.min(7, 2 + r.widthM / 4) : 3, opacity: 0.85 },
      );
      line.bindTooltip(`${r.name || r.highway} · ${r.widthM != null ? `${r.widthM} m` : "no width"}${r.lanes != null ? ` · ${r.lanes} lanes` : ""}`, { sticky: true });
      line.on("click", () => setSelectedId(r.id));
      line.addTo(g);
    }
  }, [open, visible, pick, selectedId, setSelectedId]);

  useEffect(() => {
    const g = selRef.current;
    if (!g) return;
    g.clearLayers();
    const r = open && selectedId ? byId.get(selectedId) : null;
    if (!r || r.coords.length < 2) return;
    L.polyline(
      r.coords.map(([lon, lat]) => [lat, lon] as L.LatLngTuple),
      { pane: PANE, interactive: false, color: "#e11d48", weight: 9, opacity: 0.95 },
    ).addTo(g);
  }, [open, selectedId, byId]);

  return null;
}
