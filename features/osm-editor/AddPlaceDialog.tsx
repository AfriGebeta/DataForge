"use client";

// "Add place": creates a Forge place (NOT an OSM node). The point goes through
// PlaceForge's normal pipeline — POST /ingests/import → GeoValidate duplicate scoring →
// auto-merge into an existing place, the human review queue, or a new place. The map shows
// it after the next tile build.

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api-fetch";
import { API_BASE_URL } from "@/lib/api-config";
import { fetchCategories } from "@/features/category/categories/api";
import type { CategoryTreeNode } from "@/features/category/categories/types";

type Props = {
  at: { lat: number; lon: number };
  onClose: () => void;
  flash: (text: string) => void;
};

function flatten(nodes: CategoryTreeNode[], out: CategoryTreeNode[] = []): CategoryTreeNode[] {
  for (const n of nodes) {
    out.push(n);
    if (n.children?.length) flatten(n.children, out);
  }
  return out;
}

export default function AddPlaceDialog({ at, onClose, flash }: Props) {
  const [name, setName] = useState("");
  const [query, setQuery] = useState("");
  const [slug, setSlug] = useState("");
  const [options, setOptions] = useState<CategoryTreeNode[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const h = setTimeout(() => {
      void fetchCategories(30, 0, query).then((r) => setOptions(flatten(r.data ?? [])));
    }, 250);
    return () => clearTimeout(h);
  }, [query]);

  async function submit() {
    if (!name.trim()) return setError("Name is required");
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch(`${API_BASE_URL}/api/v1/ingests/import`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          channel_id: "map-editor",
          source_type: "USER_SUBMISSION",
          external_id: `map-editor-${Date.now()}-${at.lat.toFixed(6)}-${at.lon.toFixed(6)}`,
          name: name.trim(),
          category: slug,
          lat: at.lat,
          lng: at.lon,
          country: "Ethiopia",
        }),
      });
      if (!res.ok) throw new Error((await res.text()) || `HTTP ${res.status}`);
      const body = await res.json().catch(() => ({}));
      const decision = String(body?.aiDecision ?? body?.ai_decision ?? "").toUpperCase();
      flash(
        decision.includes("MERGE")
          ? "Matched an existing place and merged"
          : decision.includes("REVIEW")
            ? "Sent to the review queue"
            : "Place created — it appears on the map after the next tile build",
      );
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="absolute left-1/2 top-16 z-[1200] w-[340px] -translate-x-1/2 rounded-lg border border-[color:var(--border)] bg-[color:var(--surface-2)] p-3 text-[12px] text-[color:var(--text-primary)] shadow-xl">
      <div className="mb-2 font-semibold">Add place to Forge</div>
      <div className="mb-2 text-[11px] opacity-70">
        {at.lat.toFixed(6)}, {at.lon.toFixed(6)}
      </div>
      <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" className="mb-2 w-full rounded border border-[color:var(--border)] bg-transparent px-2 py-1" />
      <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search category…" className="mb-1 w-full rounded border border-[color:var(--border)] bg-transparent px-2 py-1" />
      <select value={slug} onChange={(e) => setSlug(e.target.value)} className="mb-2 w-full rounded border border-[color:var(--border)] bg-[color:var(--surface-2)] px-2 py-1">
        <option value="">No category</option>
        {options.map((c) => (
          <option key={c.id} value={c.slug}>
            {c.name?.en ?? c.slug}
          </option>
        ))}
      </select>
      {error ? <div className="mb-2 text-red-400">{error}</div> : null}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onClose} className="rounded border border-[color:var(--border)] px-2 py-1">
          Cancel
        </button>
        <button type="button" disabled={busy} onClick={() => void submit()} className="rounded bg-[color:var(--orange-500)] px-3 py-1 text-white disabled:opacity-50">
          {busy ? "Saving…" : "Add place"}
        </button>
      </div>
    </div>
  );
}
