import { pageConfig as VerificationQueueConfig } from './verification-queue/config';
import { pageConfig as GeographicValidationConfig } from './geographic-validation/config';
import { pageConfig as UnmatchedConfig } from './unmatched-categories/config';
export const pageTitles = {
  [VerificationQueueConfig.path]: VerificationQueueConfig.title,
  [GeographicValidationConfig.path]: GeographicValidationConfig.title,
  [UnmatchedConfig.path]: UnmatchedConfig.title,
} as const;
