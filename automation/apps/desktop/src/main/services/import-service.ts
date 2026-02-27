import path from "node:path";
import type {
  ImportError,
  MissingFieldPrompt,
  MissingFieldResolution,
  RunProgressEvent,
  RunImportRequest,
  RunImportResult,
  TaskCandidate
} from "@shared/types";
import type { AppDatabase } from "@main/db/client";
import type { ProjectBridge } from "@main/com/project-bridge";
import { GENERIC_IMPORT_ERROR_MESSAGE } from "@shared/error-messages";
import { getFileMetadata } from "@main/utils/file-metadata";
import type { ExtractionService } from "./extractors";
import { evaluateDuplicates } from "./duplicate-service";
import { buildPlacementPlan } from "./placement-service";
import type { SettingsService } from "./settings-service";
import { normalizeTaskCandidates } from "./task-normalizer";
import { logger, recordAudit, recordFailure } from "@main/utils/logger";

interface MissingFieldEvaluation {
  prompts: MissingFieldPrompt[];
  candidates: TaskCandidate[];
}

const GENERIC_WRITE_ERROR_MESSAGE = "Scrierea sarcinii a eșuat din cauza unei erori interne.";
const NO_CANDIDATES_MESSAGE = "Nu au fost extrase sarcini candidate din fișierele selectate.";

function findMissingFields(candidate: TaskCandidate): Array<"name" | "start" | "finish" | "resources"> {
  const missing: Array<"name" | "start" | "finish" | "resources"> = [];
  if (!candidate.name) missing.push("name");
  if (!candidate.start) missing.push("start");
  if (!candidate.finish) missing.push("finish");
  if (!candidate.resources || candidate.resources.length === 0) missing.push("resources");
  return missing;
}

function applyMissingResolutions(
  candidates: TaskCandidate[],
  resolutions: MissingFieldResolution[] | undefined
): MissingFieldEvaluation {
  const map = new Map((resolutions ?? []).map((resolution) => [resolution.candidateId, resolution]));
  const prompts: MissingFieldPrompt[] = [];
  const patched: TaskCandidate[] = [];

  for (const candidate of candidates) {
    const missing = findMissingFields(candidate);
    if (missing.length === 0) {
      patched.push(candidate);
      continue;
    }

    const resolution = map.get(candidate.candidateId);
    if (!resolution) {
      prompts.push({
        candidateId: candidate.candidateId,
        candidateName: candidate.name,
        missingFields: missing
      });
      patched.push(candidate);
      continue;
    }

    patched.push({
      ...candidate,
      name: resolution.name,
      start: resolution.start,
      finish: resolution.finish,
      resources: resolution.resources
    });
  }

  return {
    prompts,
    candidates: patched
  };
}

export class ImportService {
  constructor(
    private readonly db: AppDatabase,
    private readonly settingsService: SettingsService,
    private readonly extractionService: ExtractionService,
    private readonly projectBridge: ProjectBridge
  ) {}

  async runImport(
    input: RunImportRequest,
    onProgress?: (event: RunProgressEvent) => void
  ): Promise<RunImportResult> {
    const runId = await this.db.createRun({
      mppPath: input.mppPath,
      cloudOcrEnabled: input.cloudOcrEnabled
    });

    const emitProgress = (phase: RunProgressEvent["phase"], message: string, details?: unknown): void => {
      const event: RunProgressEvent = {
        runId,
        phase,
        message,
        timestamp: new Date().toISOString()
      };
      onProgress?.(event);
      recordAudit({
        runId,
        phase,
        message,
        details
      });
    };

    emitProgress("starting", `Rularea a început cu ${input.sourcePaths.length} fișier(e) sursă.`, {
      mppPath: input.mppPath,
      sourcePaths: input.sourcePaths,
      sourceCount: input.sourcePaths.length,
      cloudOcrEnabled: input.cloudOcrEnabled,
      hasDuplicateResolutions: Boolean(input.duplicateResolutions?.length),
      hasMissingFieldResolutions: Boolean(input.missingFieldResolutions?.length)
    });

    let createdTasks = 0;
    let updatedTasks = 0;
    let skippedTasks = 0;
    let projectOpened = false;
    const errors: ImportError[] = [];
    const writeOperations: RunImportResult["writeOperations"] = [];

    try {
      emitProgress("health_check", "Se verifică disponibilitatea Microsoft Project COM (timeout: 45s).", {
        timeoutMs: 45000
      });
      const health = await this.projectBridge.healthPing();
      if (!health.ok) {
        throw new Error(health.message ?? "Microsoft Project COM is unavailable");
      }
      emitProgress("health_check", "Conexiunea cu Microsoft Project COM este disponibilă.", {
        response: health
      });

      emitProgress("settings", "Se încarcă setările de extracție.", {
        cloudOcrEnabled: input.cloudOcrEnabled
      });
      const settings = await this.settingsService.getSettings();
      const allCandidates: TaskCandidate[] = [];

      for (const [index, sourcePath] of input.sourcePaths.entries()) {
        const sourceName = path.basename(sourcePath) || sourcePath;
        emitProgress("source_started", `Se citește fișierul ${index + 1}/${input.sourcePaths.length}: ${sourceName}`, {
          index: index + 1,
          total: input.sourcePaths.length,
          sourcePath,
          sourceName
        });

        const metadata = await getFileMetadata(sourcePath);
        const fileId = await this.db.addFile({
          runId,
          ...metadata,
          processingStatus: "processing"
        });

        const outcome = await this.extractionService.extract(
          sourcePath,
          metadata.mime,
          input.cloudOcrEnabled,
          settings
        );
        const successfulAttempts = outcome.attempts.filter((attempt) => attempt.status === "success").length;
        emitProgress(
          "source_extracted",
          `Extragerea s-a încheiat pentru ${sourceName} (${successfulAttempts}/${outcome.attempts.length} încercări reușite).`,
          {
            sourcePath,
            sourceName,
            successfulAttempts,
            totalAttempts: outcome.attempts.length,
            attempts: outcome.attempts.map((attempt) => ({
              engine: attempt.engine,
              status: attempt.status,
              durationMs: attempt.durationMs,
              error: attempt.error,
              textLength: attempt.text.length
            }))
          }
        );

        for (const attempt of outcome.attempts) {
          await this.db.addExtractionEvent({
            runId,
            fileId,
            engine: attempt.engine,
            status: attempt.status,
            durationMs: attempt.durationMs,
            rawExcerpt: attempt.text.slice(0, 2000) || null,
            error: attempt.error
          });
        }

        const normalized = normalizeTaskCandidates(outcome.text, fileId, sourcePath);
        emitProgress("source_normalized", `Au fost identificate ${normalized.length} taskuri candidate din ${sourceName}.`, {
          sourcePath,
          sourceName,
          candidateCount: normalized.length,
          candidateIds: normalized.map((candidate) => candidate.candidateId)
        });
        for (const candidate of normalized) {
          allCandidates.push(candidate);
        }

        await this.db.updateFileStatus(fileId, normalized.length > 0 ? "processed" : "empty");
        emitProgress(
          "source_completed",
          `Fișier finalizat: ${sourceName} (${normalized.length > 0 ? "procesat" : "fără taskuri"}).`,
          {
            sourcePath,
            sourceName,
            fileId,
            processingStatus: normalized.length > 0 ? "processed" : "empty",
            metadata
          }
        );
      }

      if (allCandidates.length === 0) {
        await this.db.completeRun({
          runId,
          status: "partial",
          createdTasks: 0,
          skippedTasks: 0,
          errorSummary: NO_CANDIDATES_MESSAGE
        });

        emitProgress("completed", "Nu au fost extrase taskuri candidate; rularea s-a încheiat parțial.", {
          status: "partial",
          createdTasks: 0,
          updatedTasks: 0,
          skippedTasks: 0,
          errors: [{ code: "NO_CANDIDATES", message: NO_CANDIDATES_MESSAGE }]
        });

        return {
          runId,
          status: "partial",
          createdTasks: 0,
          updatedTasks: 0,
          skippedTasks: 0,
          writeOperations: [],
          errors: [{ code: "NO_CANDIDATES", message: NO_CANDIDATES_MESSAGE }]
        };
      }

      const missingEvaluation = applyMissingResolutions(allCandidates, input.missingFieldResolutions);
      emitProgress(
        "candidate_summary",
        `Pregătite ${missingEvaluation.candidates.length} taskuri candidate; ${missingEvaluation.prompts.length} necesită completare de câmpuri.`,
        {
          candidateCount: missingEvaluation.candidates.length,
          missingPromptCount: missingEvaluation.prompts.length,
          candidates: missingEvaluation.candidates.map((candidate) => ({
            candidateId: candidate.candidateId,
            name: candidate.name ?? null,
            start: candidate.start ?? null,
            finish: candidate.finish ?? null,
            resources: candidate.resources ?? [],
            sourceFileId: candidate.sourceFileId
          })),
          missingPrompts: missingEvaluation.prompts
        }
      );
      for (const candidate of missingEvaluation.candidates) {
        await this.db.addTaskCandidate({
          runId,
          candidate,
          needsInput: findMissingFields(candidate).length > 0
        });
      }

      emitProgress("project_opened", "Se deschide fișierul proiect țintă.", {
        mppPath: input.mppPath
      });
      await this.projectBridge.open(input.mppPath);
      projectOpened = true;
      const structure = await this.projectBridge.scanStructure();
      emitProgress(
        "structure_scanned",
        `Structura proiectului a fost citită (${structure.existingTasks.length} taskuri, ${structure.summaryTasks.length} sumarizări).`,
        {
          existingTaskCount: structure.existingTasks.length,
          summaryTaskCount: structure.summaryTasks.length,
          summaryTasks: structure.summaryTasks
        }
      );
      const duplicateEvaluation = evaluateDuplicates({
        candidates: missingEvaluation.candidates,
        existingTasks: structure.existingTasks,
        resolutions: input.duplicateResolutions
      });
      emitProgress(
        "duplicate_checked",
        `Verificarea dublurilor s-a încheiat (${duplicateEvaluation.accepted.length} acceptate, ${duplicateEvaluation.prompts.length} decizii în așteptare).`,
        {
          acceptedCount: duplicateEvaluation.accepted.length,
          promptCount: duplicateEvaluation.prompts.length,
          skippedCount: duplicateEvaluation.skippedCount,
          checks: duplicateEvaluation.checks,
          prompts: duplicateEvaluation.prompts
        }
      );

      for (const check of duplicateEvaluation.checks) {
        await this.db.addDuplicateCheck({
          runId,
          candidateId: check.candidateId,
          matchedTaskRef: check.matchedTaskRef,
          rule: "name+date_overlap",
          decision: check.decision
        });
      }

      if (missingEvaluation.prompts.length > 0 || duplicateEvaluation.prompts.length > 0) {
        skippedTasks = duplicateEvaluation.skippedCount;

        emitProgress(
          "waiting_user_input",
          `Se așteaptă confirmarea utilizatorului (${missingEvaluation.prompts.length} completări câmpuri, ${duplicateEvaluation.prompts.length} decizii pentru dubluri).`,
          {
            missingFieldPrompts: missingEvaluation.prompts,
            duplicatePrompts: duplicateEvaluation.prompts
          }
        );
        await this.projectBridge.abort();
        await this.db.completeRun({
          runId,
          status: "needs_user_input",
          createdTasks: 0,
          skippedTasks,
          errorSummary: null
        });

        return {
          runId,
          status: "needs_user_input",
          createdTasks: 0,
          updatedTasks: 0,
          skippedTasks,
          writeOperations: [],
          duplicatePrompts: duplicateEvaluation.prompts,
          missingFieldPrompts: missingEvaluation.prompts,
          errors: []
        };
      }

      const placementPlan = buildPlacementPlan(duplicateEvaluation.accepted, structure.summaryTasks);
      emitProgress("placement_built", `Planul de plasare a fost pregătit pentru ${placementPlan.length} taskuri.`, {
        placementPlan
      });
      emitProgress("writing_project", `Se aplică ${duplicateEvaluation.accepted.length} operațiuni în proiect.`, {
        acceptedTasks: duplicateEvaluation.accepted.map((task) => ({
          candidateId: task.candidateId,
          name: task.name ?? null,
          start: task.start ?? null,
          finish: task.finish ?? null,
          resources: task.resources ?? [],
          updateTargetUid: task.updateTargetUid ?? null
        }))
      });
      const writeResults = await this.projectBridge.applyImport(duplicateEvaluation.accepted, placementPlan);

      for (const [index, result] of writeResults.entries()) {
        const userWriteMessage = result.action === "error" ? GENERIC_WRITE_ERROR_MESSAGE : result.message;
        if (result.action === "create") {
          createdTasks += 1;
        } else if (result.action === "update") {
          updatedTasks += 1;
        } else if (result.action === "skip") {
          skippedTasks += 1;
        } else {
          errors.push({ code: "WRITE_ERROR", message: userWriteMessage, candidateId: result.candidateId });
          recordFailure({
            source: "import-service",
            message: "Project write operation failed",
            details: {
              runId,
              candidateId: result.candidateId,
              projectTaskUid: result.projectTaskUid ?? null,
              bridgeMessage: result.message
            }
          });
        }

        writeOperations?.push({
          candidateId: result.candidateId,
          action: result.action,
          projectTaskUid: result.projectTaskUid ?? null,
          message: userWriteMessage
        });

        emitProgress(
          "write_progress",
          `Scriere ${index + 1}/${writeResults.length}: ${
            result.action === "create"
              ? "creare"
              : result.action === "update"
                ? "actualizare"
                : result.action === "skip"
                  ? "omit"
                  : "eroare"
          } (${result.candidateId}).`,
          {
            index: index + 1,
            total: writeResults.length,
            writeResult: {
              ...result,
              message: userWriteMessage
            },
            internalBridgeMessage: result.action === "error" ? result.message : undefined
          }
        );

        await this.db.addWriteOperation({
          runId,
          candidateId: result.candidateId,
          action: result.action,
          projectTaskUid: result.projectTaskUid ?? null,
          fieldsBeforeJson: null,
          fieldsAfterJson: null,
          result: userWriteMessage,
          error: result.action === "error" ? userWriteMessage : null
        });
      }

      emitProgress("saving_project", "Se salvează și se închide proiectul.", {
        mppPath: input.mppPath
      });
      await this.projectBridge.saveAndClose();

      const status = errors.length === 0 ? "completed" : "partial";
      await this.db.completeRun({
        runId,
        status,
        createdTasks,
        skippedTasks,
        errorSummary: errors.length > 0 ? `${errors.length} erori la scrierea sarcinilor` : null
      });

      emitProgress(
        "completed",
        `Rulare finalizată cu status ${
          status === "completed" ? "finalizat" : "parțial"
        } (${createdTasks} create, ${updatedTasks} actualizate, ${skippedTasks} omise, ${errors.length} erori).`,
        {
          status,
          createdTasks,
          updatedTasks,
          skippedTasks,
          errors,
          writeOperations
        }
      );

      return {
        runId,
        status,
        createdTasks,
        updatedTasks,
        skippedTasks,
        writeOperations,
        errors
      };
    } catch (error) {
      logger.error("Import run failed", error);
      recordFailure({
        source: "import-service",
        message: "Import run failed",
        details: {
          runId,
          mppPath: input.mppPath,
          sourcePaths: input.sourcePaths,
          cloudOcrEnabled: input.cloudOcrEnabled,
          createdTasks,
          updatedTasks,
          skippedTasks,
          error: error instanceof Error
            ? {
                name: error.name,
                message: error.message,
                stack: error.stack
              }
            : String(error)
        }
      });
      if (projectOpened) {
        await this.projectBridge.abort().catch(() => undefined);
      }

      const internalMessage = error instanceof Error ? error.message : String(error);
      const userMessage = GENERIC_IMPORT_ERROR_MESSAGE;
      errors.push({ code: "IMPORT_FAILED", message: userMessage });

      try {
        await this.db.completeRun({
          runId,
          status: "failed",
          createdTasks,
          skippedTasks,
          errorSummary: userMessage
        });
      } catch (databaseError) {
        recordFailure({
          source: "import-service",
          message: "Failed to persist failed import status",
          details: {
            runId,
            internalMessage,
            databaseError: databaseError instanceof Error
              ? {
                  name: databaseError.name,
                  message: databaseError.message,
                  stack: databaseError.stack
                }
              : String(databaseError)
          }
        });
      }

      emitProgress("failed", userMessage, {
        error: userMessage,
        internalError: internalMessage,
        createdTasks,
        updatedTasks,
        skippedTasks,
        writeOperations
      });

      return {
        runId,
        status: "failed",
        createdTasks,
        updatedTasks,
        skippedTasks,
        writeOperations,
        errors
      };
    }
  }
}
