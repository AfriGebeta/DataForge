"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { fetchCategories, flattenCategoryTree, getLocalizedName } from "@/features/category/categories/api";
import type { Category } from "@/features/category/categories/types";
import {
  fetchUnmatched,
  fetchUnmatchedPlaces,
  matchOsmCategory,
  type OsmImportStatus,
  type UnmatchedPlace,
} from "@/features/category/osm-import/api";
import { GlassCard } from "@/features/shared/GlassCard";

/**
 * Review queue for imported places whose OSM type matches no category. Matching a type gives its
 * places that category and remembers it for later imports.
 */
export default function UnmatchedCategoriesPage() {
  const [terms, setTerms] = useState<OsmImportStatus["unmatched"] | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<string | null>(null);
  const [places, setPlaces] = useState<{ key: string; rows: UnmatchedPlace[] } | null>(null);
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setTerms(await fetchUnmatched());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load the queue.");
    }
  }, []);

  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    // Big limit on purpose: the category endpoint pages, and the picker needs all of them.
    void fetchCategories(10000, 0)
      .then((page) => setCategories(flattenCategoryTree(page.data)))
      .catch(() => setError("Unable to load the categories."));
    return () => clearTimeout(first);
  }, [load]);

  const toggle = (key: string) => {
    if (open === key) {
      setOpen(null);
      return;
    }
    setOpen(key);
    setPlaces(null);
    void fetchUnmatchedPlaces(key)
      .then((rows) => setPlaces({ key, rows }))
      .catch(() => setError("Unable to load the places."));
  };

  const match = async (key: string, term: string) => {
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const result = await matchOsmCategory(term, picked[key]);
      setFeedback(`Matched ${term}: ${result.placesUpdated} places updated.`);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not match the category.");
    } finally {
      setBusy(false);
    }
  };

  const sorted = [...categories].sort((a, b) => getLocalizedName(a, "en").localeCompare(getLocalizedName(b, "en")));
  const shown = (terms ?? []).filter((t) => t.term.toLowerCase().includes(search.trim().toLowerCase()));
  const totalPlaces = (terms ?? []).reduce((sum, t) => sum + t.places, 0);

  return (
    <div className="category-structure-page">
      <div className="page-header">
        <h2>Unmatched Categories</h2>
        <p>{terms ? `${terms.length} types · ${totalPlaces} places waiting for a category` : "Loading…"}</p>
      </div>

      {feedback ? <div className="category-feedback">{feedback}</div> : null}
      {error ? <div className="category-inline-error">{error}</div> : null}

      <GlassCard flat className="card">
        <div style={{ padding: 16, display: "grid", gap: 10 }}>
          <input
            type="search"
            aria-label="Search types"
            placeholder="Search by type…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {terms && !shown.length ? <div>Nothing waiting.</div> : null}
          {shown.map((t) => (
            <div key={t.key} style={{ borderTop: "1px solid var(--surface-3)", paddingTop: 10 }}>
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <button type="button" className="btn sm" aria-expanded={open === t.key} onClick={() => toggle(t.key)}>
                  <i className={`ti ${open === t.key ? "ti-chevron-down" : "ti-chevron-right"}`} />
                  <span className="mono">{t.term}</span>
                </button>
                <span style={{ flex: 1 }}>{t.places} places</span>
                <select
                  aria-label={`Category for ${t.term}`}
                  value={picked[t.key] ?? ""}
                  onChange={(e) => setPicked((p) => ({ ...p, [t.key]: e.target.value }))}
                >
                  <option value="">Choose a category…</option>
                  {sorted.map((c) => (
                    <option key={c.id} value={c.id}>
                      {getLocalizedName(c, "en")}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn sm"
                  disabled={busy || !picked[t.key]}
                  onClick={() => void match(t.key, t.term)}
                >
                  Match
                </button>
              </div>
              {open === t.key ? (
                <ul style={{ margin: "8px 0 0 24px", display: "grid", gap: 4 }}>
                  {places?.key === t.key ? (
                    places.rows.map((p) => (
                      <li key={p.id}>
                        <Link href={`/place/list/${p.id}`}>{p.name || `Place ${p.id}`}</Link>
                        <span className="mono">
                          {" "}
                          {p.lat.toFixed(5)}, {p.lng.toFixed(5)}
                        </span>
                        {p.visible ? "" : " · awaiting review"}
                      </li>
                    ))
                  ) : (
                    <li>Loading…</li>
                  )}
                </ul>
              ) : null}
            </div>
          ))}
        </div>
      </GlassCard>
    </div>
  );
}
