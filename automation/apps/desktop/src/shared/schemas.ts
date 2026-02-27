import { z } from "zod";

const ALLOWED_SOURCE_EXTENSIONS = ["pdf", "docx", "json", "xls", "csv", "png", "jpg", "jpeg", "gif", "bmp", "tif", "tiff", "webp"];
export const HISTORY_RUN_LIMIT_MIN = 1;
export const HISTORY_RUN_LIMIT_MAX = 100;
export const HISTORY_RUN_LIMIT_DEFAULT = 20;

function hasAllowedSourceExtension(filePath: string): boolean {
  const match = filePath.toLowerCase().match(/\.([a-z0-9]+)$/);
  if (!match) {
    return false;
  }
  const ext = match[1];
  return !!ext && ALLOWED_SOURCE_EXTENSIONS.includes(ext);
}

export const duplicateResolutionSchema = z.object({
  candidateId: z.string().min(1),
  decision: z.enum(["skip", "create_anyway", "update_existing"])
});

export const missingFieldResolutionSchema = z.object({
  candidateId: z.string().min(1),
  name: z.string().min(1),
  start: z.string().min(1),
  finish: z.string().min(1),
  resources: z.array(z.string())
});

export const runImportRequestSchema = z.object({
  mppPath: z.string().min(1),
  sourcePaths: z
    .array(
      z
        .string()
        .min(1)
        .refine((value) => hasAllowedSourceExtension(value), {
          message: "Unsupported source file type"
        })
    )
    .length(1),
  cloudOcrEnabled: z.boolean(),
  duplicateResolutions: z.array(duplicateResolutionSchema).optional(),
  missingFieldResolutions: z.array(missingFieldResolutionSchema).optional()
});

export const settingsInputSchema = z.object({
  gcpServiceAccountPath: z.string().min(1),
  gcpProjectId: z.string().min(1),
  gcpLocation: z.string().min(1),
  gcpProcessorId: z.string().min(1)
});

export const historyQuerySchema = z.object({
  limit: z
    .number()
    .int()
    .min(HISTORY_RUN_LIMIT_MIN)
    .default(HISTORY_RUN_LIMIT_DEFAULT)
    .transform((value) => Math.min(value, HISTORY_RUN_LIMIT_MAX))
});
