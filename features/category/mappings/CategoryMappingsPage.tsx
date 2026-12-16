"use client";

import { useCallback, useEffect, useState } from "react";
import { fetchCategories, flattenCategoryTree, getLocalizedName } from "../categories/api";
import type { Category } from "../categories/types";
import { GlassCard } from "@/features/shared/GlassCard";
import { fetchMappings, updateMapping, type CategoryMapping } from "./api";

const PAGE_SIZE = 50;

/** Which category each source term (including OSM types) goes to when a place is imported. */
export default function CategoryMappingsPage() {
  const [rows, setRows] = useState<CategoryMapping[] | null>(null);
  const [total, setTotal] = useState(0);
  const [categories, setCategories] = useState<Category[]>([]);
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [offset, setOffset] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const page = await fetchMappings(search, PAGE_SIZE, offset);
      setRows(page.data);
      setTotal(page.total);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load the mappings.");
    }
  }, [search, offset]);

  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    return () => clearTimeout(first);
  }, [load]);

  useEffect(() => {
    // Big limit on purpose: the category endpoint pages, and the picker needs all of them.
    void fetchCategories(10000, 0)
      .then((page) => setCategories(flattenCategoryTree(page.data)))
      .catch(() => setError("Unable to load the categories."));
  }, []);

  useEffect(() => {
    const handle = setTimeout(() => {
      setSearch(searchInput.trim());
      setOffset(0);
    }, 300);
    return () => clearTimeout(handle);
  }, [searchInput]);

  const save = async (row: CategoryMapping) => {
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      await updateMapping(row.key, picked[row.key]);
      setFeedback(`Saved the mapping for ${row.term}.`);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the mapping.");
    } finally {
      setBusy(false);
    }
  };

  const sorted = [...categories].sort((a, b) => getLocalizedName(a, "en").localeCompare(getLocalizedName(b, "en")));

  return (
    <div className="category-structure-page">
      <div className="page-header">
        <h2>Category Mappings</h2>
        <p>
          Which category each term or OSM type goes to on import. A change applies to later imports; places already
          saved keep their category.
        </p>
      </div>

      {feedback ? <div className="category-feedback">{feedback}</div> : null}
      {error ? <div className="category-inline-error">{error}</div> : null}

      <GlassCard flat className="card">
        <div style={{ padding: 16, display: "grid", gap: 10 }}>
          <input
            type="search"
            aria-label="Search mappings"
            placeholder="Search by term or category…"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
          />
          {rows && !rows.length ? <div>No mappings found.</div> : null}
          {rows?.map((row) => (
            <div
              key={row.key}
              style={{
                borderTop: "1px solid var(--surface-3)",
                paddingTop: 10,
                display: "flex",
                gap: 8,
                alignItems: "center",
                flexWrap: "wrap",
              }}
            >
              <span className="mono" style={{ flex: 1, minWidth: 200 }}>
                {row.term}
              </span>
              <span style={{ minWidth: 70, color: "var(--text-muted)" }}>{row.source}</span>
              <select
                aria-label={`Category for ${row.term}`}
                value={picked[row.key] ?? row.categoryId}
                onChange={(e) => setPicked((p) => ({ ...p, [row.key]: e.target.value }))}
              >
                {categories.length ? null : <option value={row.categoryId}>{row.categoryName}</option>}
                {sorted.map((c) => (
                  <option key={c.id} value={c.id}>
                    {getLocalizedName(c, "en")}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn sm"
                disabled={busy || !picked[row.key] || picked[row.key] === row.categoryId}
                onClick={() => void save(row)}
              >
                Save
              </button>
            </div>
          ))}
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <button
              type="button"
              className="btn sm"
              disabled={offset === 0}
              onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
            >
              Previous
            </button>
            <span>
              {total ? `${offset + 1}–${Math.min(offset + PAGE_SIZE, total)} of ${total}` : ""}
            </span>
            <button
              type="button"
              className="btn sm"
              disabled={offset + PAGE_SIZE >= total}
              onClick={() => setOffset(offset + PAGE_SIZE)}
            >
              Next
            </button>
          </div>
        </div>
      </GlassCard>
    </div>
  );
}
