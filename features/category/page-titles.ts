import { pageConfig as MappingsConfig } from "./mappings/config";
import { pageConfig as OsmImportConfig } from "./osm-import/config";
import { pageConfig as CategoryStructureConfig } from "./categories/sections/category-structure/config";
import { pageConfig as NewCategoryConfig } from "./categories/sections/add-category-form/config";

export const pageTitles = {
  [CategoryStructureConfig.path]: CategoryStructureConfig.title,
  [NewCategoryConfig.path]: NewCategoryConfig.title,
  [OsmImportConfig.path]: OsmImportConfig.title,
  [MappingsConfig.path]: MappingsConfig.title,
} as const;
