import type {
  DuplicatePrompt,
  DuplicateResolution,
  ExistingProjectTask,
  TaskCandidate
} from "@shared/types";

function normalizeName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function parseDate(value?: string): number | null {
  if (!value) {
    return null;
  }
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? null : time;
}

function dateOverlap(aStart?: string, aFinish?: string, bStart?: string, bFinish?: string): boolean {
  const aS = parseDate(aStart);
  const aF = parseDate(aFinish);
  const bS = parseDate(bStart);
  const bF = parseDate(bFinish);

  if (aS === null || aF === null || bS === null || bF === null) {
    return true;
  }

  return aS <= bF && bS <= aF;
}

export interface DuplicateCheckRecord {
  candidateId: string;
  matchedTaskRef: string;
  decision: "skip" | "create_anyway" | "update_existing" | null;
}

export interface DuplicateEvaluation {
  prompts: DuplicatePrompt[];
  checks: DuplicateCheckRecord[];
  accepted: TaskCandidate[];
  skippedCount: number;
}

export function evaluateDuplicates(input: {
  candidates: TaskCandidate[];
  existingTasks: ExistingProjectTask[];
  resolutions?: DuplicateResolution[];
}): DuplicateEvaluation {
  const resolutionsByCandidate = new Map(
    (input.resolutions ?? []).map((resolution) => [resolution.candidateId, resolution.decision])
  );

  const prompts: DuplicatePrompt[] = [];
  const checks: DuplicateCheckRecord[] = [];
  const accepted: TaskCandidate[] = [];
  let skippedCount = 0;

  for (const candidate of input.candidates) {
    if (!candidate.name) {
      accepted.push(candidate);
      continue;
    }

    const normalizedCandidate = normalizeName(candidate.name);

    const duplicateAgainstExisting = input.existingTasks.find((task) => {
      if (!task.name) {
        return false;
      }

      if (normalizeName(task.name) !== normalizedCandidate) {
        return false;
      }

      return dateOverlap(candidate.start, candidate.finish, task.start, task.finish);
    });

    const duplicateAgainstBatch = accepted.find((task) => {
      if (!task.name) {
        return false;
      }
      return normalizeName(task.name) === normalizedCandidate && dateOverlap(candidate.start, candidate.finish, task.start, task.finish);
    });

    const matched = duplicateAgainstExisting ?? duplicateAgainstBatch;
    if (!matched) {
      accepted.push(candidate);
      continue;
    }

    const matchedRef = "uid" in matched ? matched.uid : matched.candidateId;
    const matchedName = matched.name ?? "Unnamed Task";
    const decision = resolutionsByCandidate.get(candidate.candidateId) ?? null;

    checks.push({
      candidateId: candidate.candidateId,
      matchedTaskRef: matchedRef,
      decision
    });

    if (!decision) {
      prompts.push({
        candidateId: candidate.candidateId,
        candidateName: candidate.name,
        matchedTaskRef: matchedName,
        updateTargetUid: duplicateAgainstExisting?.uid,
        reason: "Nume și interval de timp suprapuse cu un task existent sau deja acceptat în această rulare"
      });
      continue;
    }

    if (decision === "skip") {
      skippedCount += 1;
      continue;
    }

    if (decision === "update_existing") {
      if (duplicateAgainstExisting?.uid) {
        accepted.push({
          ...candidate,
          updateTargetUid: duplicateAgainstExisting.uid
        });
        continue;
      }

      accepted.push(candidate);
      continue;
    }

    accepted.push(candidate);
  }

  return {
    prompts,
    checks,
    accepted,
    skippedCount
  };
}
