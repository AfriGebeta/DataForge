import { apiFetch } from "@/lib/api-fetch";
import { API_BASE_URL } from "@/lib/api-config";
import type { Ring } from "./lib/prepare";

const ENDPOINT = `${API_BASE_URL}/api/v1/3d-models`;

export type ModelStatus = "draft" | "live" | "removed";

export interface Model3D {
  id: string;
  name: string;
  sourceName: string;
  version: number;
  fileName: string;
  fileBytes: number;
  fileSha256: string;
  lng: number;
  lat: number;
  bearing: number;
  scale: number;
  altitude: number;
  facing: number | null;
  height: number | null;
  sizeM: [number, number, number] | null;
  replaceBuilding: boolean;
  /** Ground outline, [east, north] metres around the model's origin. */
  outline: Ring[] | null;
  /** [lng, lat] rings, for models imported without an outline. */
  footprints: Ring[] | null;
  buildings: Array<string | number> | null;
  extra: Record<string, unknown>;
  status: ModelStatus;
  note: string;
  createdBy: string | null;
  updatedBy: string | null;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** What can be sent about a model; left out = unchanged. */
export interface ModelMeta {
  id?: string;
  name?: string;
  sourceName?: string;
  lng?: number;
  lat?: number;
  bearing?: number;
  scale?: number;
  altitude?: number;
  facing?: number | null;
  height?: number | null;
  sizeM?: [number, number, number] | null;
  replaceBuilding?: boolean;
  outline?: Ring[] | null;
  footprints?: Ring[] | null;
  buildings?: Array<string | number> | null;
  extra?: Record<string, unknown>;
  note?: string;
  status?: ModelStatus;
  version?: number;
  /** Imports only: keep the file name the model has on the map (several may share one). */
  fileName?: string;
}

export interface ListResult {
  data: Model3D[];
  counts: { status: ModelStatus; count: number }[];
  canPublish: boolean;
}

async function json<T>(res: Response): Promise<T> {
  const body = res.ok ? await res.json() : await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((typeof body?.error === "string" ? body.error : body?.error?.message) || `Request failed (${res.status})`);
  return body as T;
}

export async function listModels(signal?: AbortSignal): Promise<ListResult> {
  return json(await apiFetch(ENDPOINT, { signal }));
}

function form(meta: ModelMeta, glb?: Uint8Array) {
  const f = new FormData();
  f.set("meta", JSON.stringify(meta));
  if (glb) f.set("file", new Blob([glb as BlobPart], { type: "model/gltf-binary" }), "model.glb");
  return f;
}

export async function createModel(meta: ModelMeta, glb: Uint8Array): Promise<Model3D> {
  return json(await apiFetch(ENDPOINT, { method: "POST", body: form(meta, glb) }));
}

export async function replaceFile(id: string, glb: Uint8Array, meta: ModelMeta = {}): Promise<Model3D> {
  return json(await apiFetch(`${ENDPOINT}/${encodeURIComponent(id)}/file`, { method: "POST", body: form(meta, glb) }));
}

export async function patchModel(id: string, meta: ModelMeta): Promise<Model3D> {
  return json(await apiFetch(`${ENDPOINT}/${encodeURIComponent(id)}`, {
    method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(meta),
  }));
}

export async function setStatus(ids: string[], status: ModelStatus): Promise<{ changed: number }> {
  return json(await apiFetch(`${ENDPOINT}/status`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids, status }),
  }));
}

/** The model's current .glb, for the preview. */
export async function fetchFile(id: string, signal?: AbortSignal): Promise<ArrayBuffer> {
  const res = await apiFetch(`${ENDPOINT}/${encodeURIComponent(id)}/file`, { signal });
  if (!res.ok) throw new Error(`Could not load the model (${res.status})`);
  return res.arrayBuffer();
}

/** Where the tile server copies the live models from. */
export const PUBLIC_MODELS_URL = `${ENDPOINT}/public/models.json`;
