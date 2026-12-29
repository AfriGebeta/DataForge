import { Suspense } from "react";
import Models3DPage from "@/features/models-3d/Models3DPage";

export default function Page() {
  return (
    <Suspense>
      <Models3DPage />
    </Suspense>
  );
}
