import { apiFetch } from "@/lib/api-fetch";
import { API_BASE_URL } from "@/lib/api-config";

const ENDPOINT = `${API_BASE_URL}/api/v1/categories`;

export type MissingOsmTags = {
  data: { id: string; name: string; slug: string; places: number }[];
  total: number;
  places: number;
  tags: string[];
};

async function check(res: Response): Promise<Response> {
  if (res.ok) return res;
  const body = await res.json().catch(() => null);
  throw new Error(body?.error?.message ?? body?.error ?? `Request failed with status ${res.status}`);
}

export async function fetchMissingOsmTags(search: string, limit: number, offset: number) {
  const query = new URLSearchParams({ search, limit: String(limit), offset: String(offset) });
  const res = await check(await apiFetch(`${ENDPOINT}/missing-osm-tag?${query}`));
  return (await res.json()) as MissingOsmTags;
}

/** An empty tag means "no OSM equivalent": the category leaves the list for good. */
export async function setOsmTag(id: string, tag: string) {
  await check(
    await apiFetch(`${ENDPOINT}/${id}/osm-tag`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tag }),
    }),
  );
}
