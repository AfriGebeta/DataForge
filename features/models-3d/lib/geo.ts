// Placing models: the same maths as PlaceForge (model3d/repository/publish.go) and the SDK, so what
// the page draws is where the map shows the model.

import type { Ring } from "./prepare";

/** Metres per degree on the sphere the SDK (web mercator) uses. */
export const M_PER_DEG = (6378137 * Math.PI) / 180;

const round7 = (v: number) => Math.round(v * 1e7) / 1e7;

/** Outline ([east, north] metres) to [lng, lat] rings: scaled, turned `bearing` clockwise, moved. */
export function footprintsOf(outline: Ring[], lng: number, lat: number, bearing = 0, scale = 1): Ring[] {
  const b = (bearing * Math.PI) / 180, sin = Math.sin(b), cos = Math.cos(b);
  const kx = M_PER_DEG * Math.cos((lat * Math.PI) / 180);
  return outline.map((r) =>
    r.map(([e0, n0]) => {
      const e = e0 * (scale || 1), n = n0 * (scale || 1);
      return [round7(lng + (e * cos + n * sin) / kx), round7(lat + (-e * sin + n * cos) / M_PER_DEG)] as [number, number];
    }),
  );
}

/** The other way: [lng, lat] rings back to an outline around a model at lng/lat with that bearing and scale. */
export function outlineOf(footprints: Ring[], lng: number, lat: number, bearing = 0, scale = 1): Ring[] {
  const b = (bearing * Math.PI) / 180, sin = Math.sin(b), cos = Math.cos(b);
  const kx = M_PER_DEG * Math.cos((lat * Math.PI) / 180);
  return footprints.map((r) =>
    r.map(([x, y]) => {
      const e = (x - lng) * kx, n = (y - lat) * M_PER_DEG;
      // undo the clockwise turn, then the scale
      return [Math.round(((e * cos - n * sin) / (scale || 1)) * 100) / 100, Math.round(((e * sin + n * cos) / (scale || 1)) * 100) / 100] as [number, number];
    }),
  );
}

/** Rings to draw for a model (lng/lat), whichever it has. */
export function drawnFootprints(m: { outline: Ring[] | null; footprints: Ring[] | null; lng: number; lat: number; bearing: number; scale: number }): Ring[] {
  if (m.outline?.length) return footprintsOf(m.outline, m.lng, m.lat, m.bearing, m.scale);
  return m.footprints ?? [];
}

/**
 * A point given in metres from a scene origin (the senior's manifest: x east, z = -north) to lng/lat,
 * the way the landmarks so far were placed (GebetaTiles senior-landmarks-import/entries.py).
 */
export function sceneToLngLat(origin: [number, number], east: number, north: number): [number, number] {
  const [lat0, lng0] = origin;
  const lat = lat0 + north / 110540;
  const lng = lng0 + east / (111320 * Math.cos((lat0 * Math.PI) / 180));
  return [round7(lng), round7(lat)];
}

/** Metres between two [lng, lat] points (short distances). */
export function metresBetween(a: [number, number], b: [number, number]): number {
  const k = Math.cos((((a[1] + b[1]) / 2) * Math.PI) / 180);
  return Math.hypot((a[0] - b[0]) * M_PER_DEG * k, (a[1] - b[1]) * M_PER_DEG);
}

/** A model id from a name: "Holy Trinity Cathedral" -> "holy-trinity-cathedral". */
export function slug(name: string): string {
  const s = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
  return s.length >= 2 ? s : `model-${s || "x"}`;
}

/** An id not in `taken`: slug, slug-2, slug-3... */
export function freeId(base: string, taken: Set<string>): string {
  if (!taken.has(base)) return base;
  for (let i = 2; ; i++) if (!taken.has(`${base}-${i}`)) return `${base}-${i}`;
}

/** Facing from the manifest's anchor direction (fx east, fy north): degrees clockwise from north. */
export function facingOf(fx: number, fy: number): number {
  return Math.round(((Math.atan2(fx, fy) * 180) / Math.PI + 360) % 360);
}

export function titleCase(name: string): string {
  return name.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}
