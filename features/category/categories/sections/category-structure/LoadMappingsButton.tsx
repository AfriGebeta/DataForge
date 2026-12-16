"use client";

import { useEffect, useState } from "react";
import { fetchCurrentAdmin } from "@/features/verification/verification-queue/api";
import { loadCategoryMappings } from "../../api";

type Props = {
  onDone: (message: string) => void;
  onError: (message: string) => void;
};

/**
 * Loads the category mappings shipped with PlaceForge (source terms, including OSM values, to
 * Forge categories). Runs a dry run first and saves only after confirmation. ADMIN only (the
 * endpoint enforces it too).
 */
export default function LoadMappingsButton({ onDone, onError }: Props) {
  const [isAdmin, setIsAdmin] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    void fetchCurrentAdmin().then((me) => {
      if (alive) setIsAdmin(me?.permissionLevel === "ADMIN");
    });
    return () => {
      alive = false;
    };
  }, []);

  if (!isAdmin) return null;

  const onClick = async () => {
    setBusy(true);
    try {
      const plan = await loadCategoryMappings(false);
      const ok = window.confirm(
        [
          "Load the category mappings?",
          "",
          `Main categories to create: ${plan.categoriesCreated}`,
          `Terms to add or update: ${plan.aliasesSaved}`,
          `OSM terms to add or change: ${plan.osmAliasesSaved}`,
          `OSM terms with no category (left out): ${plan.osmWithoutTarget}`,
          `Unsure or unmapped rows (left out): ${plan.rowsSkipped}`,
          `Conflicting terms: ${plan.conflicts}`,
          "",
          "No places are moved and no categories are deleted.",
        ].join("\n"),
      );
      if (!ok) return;
      const result = await loadCategoryMappings(true);
      onDone(
        `Category mappings loaded: ${result.categoriesCreated} categories created, ${result.aliasesSaved + result.osmAliasesSaved} terms saved.`,
      );
    } catch (cause) {
      onError(cause instanceof Error ? cause.message : "Could not load the category mappings.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <button type="button" className="btn sm" onClick={() => void onClick()} disabled={busy}>
      <i className="ti ti-database-import" />
      {busy ? "Working…" : "Load mappings"}
    </button>
  );
}
