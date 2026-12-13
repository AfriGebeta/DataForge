import { Suspense } from "react";
import BuildingCleanupPage from "@/features/osm-editor/cleanup/BuildingCleanupPage";

export default function Page() {
  return (
    <Suspense>
      <BuildingCleanupPage />
    </Suspense>
  );
}
