// Bringing many models in at once from a folder:
//  - the senior's format: glb/*.glb + glb/manifest.json (origin_latlng, offset_m per model, x east,
//    z = -north, 1 unit = 1 m, each model centred on its plot with its base at y = 0);
//  - Gebeta's own models.json + its .glb files (what tiles.gebeta.app/static/models/ serves), to move
//    the models already on the map into PlaceForge once.

import type { Model3D, ModelMeta, ModelStatus } from "../api";
import { createModel, replaceFile } from "../api";
import { facingOf, freeId, metresBetween, sceneToLngLat, slug, titleCase } from "./geo";
import { prepare } from "./prepare";

export interface ManifestModel {
  name: string;
  file: string;
  offset_m: [number, number, number];
  size_m?: [number, number, number];
  anchor?: { name?: string; fx?: number; fy?: number };
}

export type Source =
  | { kind: "manifest"; origin: [number, number]; models: ManifestModel[]; files: Map<string, File> }
  | { kind: "gebeta"; entries: Record<string, unknown>[]; files: Map<string, File> };

/** Models nearer than this to one on the map are taken to be a new version of it. */
export const SAME_PLACE_M = 25;

const base = (f: File) => (f.webkitRelativePath || f.name).split("/").pop()!;

export async function readFolder(list: FileList | File[]): Promise<Source> {
  const files = new Map<string, File>();
  let manifest: File | undefined, modelsJson: File | undefined;
  for (const f of Array.from(list)) {
    const name = base(f);
    if (name.toLowerCase().endsWith(".glb")) files.set(name, f);
    else if (name === "manifest.json") manifest = f;
    else if (name === "models.json") modelsJson = f;
  }
  if (manifest) {
    const m = JSON.parse(await manifest.text());
    if (!Array.isArray(m?.models) || !Array.isArray(m?.origin_latlng)) throw new Error("manifest.json needs origin_latlng and models");
    return { kind: "manifest", origin: m.origin_latlng, models: m.models, files };
  }
  if (modelsJson) {
    const entries = JSON.parse(await modelsJson.text());
    if (!Array.isArray(entries)) throw new Error("models.json should be a list of models");
    return { kind: "gebeta", entries, files };
  }
  throw new Error("Pick the folder with manifest.json (or models.json) and the .glb files");
}

export interface PlanRow {
  key: string;
  name: string;
  sourceName: string;
  file?: File;
  /** Rough place before the file is read (the manifest's offset). */
  lngLat?: [number, number];
  id: string;
  /** The model on the map this replaces, when there is one. */
  replaces?: Model3D;
  /** Why this row cannot be brought in. */
  problem?: string;
  manifest?: ManifestModel;
  entry?: Record<string, unknown>;
  include: boolean;
}

export function plan(source: Source, existing: Model3D[]): PlanRow[] {
  const alive = existing.filter((m) => m.status !== "removed");
  const taken = new Set(existing.map((m) => m.id));
  const claimed = new Set<string>();
  const rows: PlanRow[] = [];
  if (source.kind === "manifest") {
    for (const m of source.models) {
      const file = source.files.get(m.file);
      const lngLat = sceneToLngLat(source.origin, m.offset_m[0], -m.offset_m[2]);
      const name = m.anchor?.name || titleCase(m.name);
      // same source name first, then the nearest model on the map at the same spot
      let replaces = alive.find((e) => e.sourceName && e.sourceName === m.name && !claimed.has(e.id));
      if (!replaces) {
        const near = alive
          .filter((e) => !claimed.has(e.id) && (!e.sourceName || e.sourceName === m.name) && e.extra?.path == null)
          .map((e) => [e, metresBetween([e.lng, e.lat], lngLat)] as const)
          .filter(([, d]) => d <= SAME_PLACE_M)
          .sort((a, b) => a[1] - b[1])[0];
        replaces = near?.[0];
      }
      let id = replaces?.id;
      if (!id) {
        id = freeId(slug(m.name), taken);
        taken.add(id);
      }
      claimed.add(id);
      rows.push({ key: m.name, name, sourceName: m.name, file, lngLat, id, replaces, manifest: m,
        problem: file ? undefined : `${m.file} is not in the folder`, include: !!file });
    }
  } else {
    for (const e of source.entries) {
      const id = String(e.id ?? "");
      const url = String(e.url ?? "");
      const file = source.files.get(url.split("/").pop() ?? "");
      const existingOne = existing.find((m) => m.id === id);
      const ll = e.lngLat as [number, number] | undefined;
      rows.push({
        key: id, name: String(e.name ?? ""), sourceName: "", file, lngLat: ll, id, entry: e,
        replaces: existingOne,
        problem: !/^[a-z0-9][a-z0-9-]*[a-z0-9]$/.test(id) ? "id is not usable" : !file ? `${url} is not in the folder`
          : existingOne ? "already in PlaceForge" : undefined,
        include: !!file && !existingOne,
      });
    }
  }
  return rows;
}

const CORE = new Set(["id", "name", "url", "lngLat", "bearing", "scale", "altitude", "replaceBuilding", "footprints", "buildings", "height", "facing"]);

/** Bring one row in. Returns the model as stored. */
export async function importRow(row: PlanRow, source: Source, status: ModelStatus): Promise<Model3D> {
  if (!row.file) throw new Error(row.problem ?? "no file");
  const bytes = new Uint8Array(await row.file.arrayBuffer());
  if (source.kind === "gebeta") {
    // Already prepared for the map: keep the file and everything about it as it is.
    const e = row.entry!;
    const extra: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(e)) if (!CORE.has(k) && !k.startsWith("_")) extra[k] = v;
    const [lng, lat] = e.lngLat as [number, number];
    const version = Number(/-v(\d+)\.glb$/.exec(String(e.url))?.[1] ?? 1);
    const meta: ModelMeta = {
      id: row.id, name: row.name, lng, lat, status,
      bearing: (e.bearing as number) ?? 0, scale: (e.scale as number) ?? 1, altitude: (e.altitude as number) ?? 0,
      facing: (e.facing as number) ?? null, height: (e.height as number) ?? null,
      replaceBuilding: e.replaceBuilding !== false,
      footprints: (e.footprints as ModelMeta["footprints"]) ?? null, buildings: (e.buildings as ModelMeta["buildings"]) ?? null,
      extra, version, fileName: String(e.url).split("/").pop(),
    };
    return createModel(meta, bytes);
  }
  const m = row.manifest!;
  const p = await prepare(bytes);
  const [lng, lat] = sceneToLngLat(source.origin, m.offset_m[0] + p.shift.east, -m.offset_m[2] + p.shift.north);
  const meta: ModelMeta = {
    sourceName: row.sourceName, lng, lat, outline: p.outline, height: p.height, sizeM: p.sizeM,
    facing: m.anchor && m.anchor.fx != null && m.anchor.fy != null ? facingOf(m.anchor.fx, m.anchor.fy) : null,
  };
  if (row.replaces) {
    // a new version of a model on the map: keep its name, place and turn come from the new file
    return replaceFile(row.replaces.id, p.glb, { ...meta, bearing: 0, scale: 1, altitude: 0, footprints: null, buildings: null });
  }
  return createModel({ ...meta, id: row.id, name: row.name, status }, p.glb);
}
