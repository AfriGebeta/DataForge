import { apiFetch } from "@/lib/api-fetch";
import { API_BASE_URL } from "@/lib/api-config";

const ENDPOINT = `${API_BASE_URL}/api/v1/categories/aliases`;

export type CategoryMapping = {
  key: string;
  term: string;
  source: string;
  categoryId: string;
  categoryName: string;
};

async function check(res: Response): Promise<Response> {
  if (res.ok) return res;
  const body = await res.json().catch(() => null);
  throw new Error(body?.error?.message ?? body?.error ?? `Request failed with status ${res.status}`);
}

export async function fetchMappings(search: string, limit: number, offset: number) {
  const query = new URLSearchParams({ search, limit: String(limit), offset: String(offset) });
  const res = await check(await apiFetch(`${ENDPOINT}?${query}`));
  return (await res.json()) as { data: CategoryMapping[]; total: number };
}

/** Affects later imports only: places already saved keep their category. */
export async function updateMapping(key: string, categoryId: string) {
  await check(
    await apiFetch(ENDPOINT, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key, categoryId }),
    }),
  );
}
