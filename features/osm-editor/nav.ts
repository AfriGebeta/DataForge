import { cleanupPageConfig, historyPageConfig, models3dPageConfig, pageConfig, roadWidthsPageConfig, tasksPageConfig } from "./config";
import type { FeatureNavGroup } from "@/features/shared/types";

export const navGroup: FeatureNavGroup = {
  title: "Map Editor",
  category: "osm-editor",
  items: [pageConfig, tasksPageConfig, cleanupPageConfig, roadWidthsPageConfig, models3dPageConfig, historyPageConfig],
};
