import type { ComponentType } from "react";
import CategoryStructurePage from "./categories/sections/category-structure/CategoryStructurePage";
import OsmImportPage from "./osm-import/OsmImportPage";
import NewCategoryPage from "./categories/sections/add-category-form/NewCategoryPage";

export const pages = {
  "category-structure": CategoryStructurePage,
  "new-category": NewCategoryPage,
  "osm-import": OsmImportPage,
} satisfies Record<string, ComponentType>;

export type PageId = keyof typeof pages;
