import { Suspense } from "react";
import RoadWidthsPage from "@/features/osm-editor/road-widths/RoadWidthsPage";

export default function Page() {
  return (
    <Suspense>
      <RoadWidthsPage />
    </Suspense>
  );
}
