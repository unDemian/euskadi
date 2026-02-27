import type { PlacementPlanItem, SummaryTask, TaskCandidate } from "@shared/types";

export const FALLBACK_SUMMARY_NAME = "Imported Tasks";
export const FALLBACK_SUMMARY_UID = "__IMPORTED_TASKS__";

function normalizeTokens(input: string): Set<string> {
  return new Set(
    input
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((token) => token.length > 1)
  );
}

function scoreSimilarity(a: string, b: string): number {
  const aTokens = normalizeTokens(a);
  const bTokens = normalizeTokens(b);

  if (aTokens.size === 0 || bTokens.size === 0) {
    return 0;
  }

  let overlap = 0;
  for (const token of aTokens) {
    if (bTokens.has(token)) {
      overlap += 1;
    }
  }

  return overlap / Math.max(aTokens.size, bTokens.size);
}

export function buildPlacementPlan(candidates: TaskCandidate[], summaryTasks: SummaryTask[]): PlacementPlanItem[] {
  const plan: PlacementPlanItem[] = [];

  for (const candidate of candidates) {
    const hint = candidate.placementHint || candidate.name || "";
    let bestUid = FALLBACK_SUMMARY_UID;
    let bestScore = 0;

    for (const summary of summaryTasks) {
      const score = scoreSimilarity(hint, summary.name);
      if (score > bestScore) {
        bestUid = summary.uid;
        bestScore = score;
      }
    }

    if (bestScore < 0.35) {
      bestUid = FALLBACK_SUMMARY_UID;
    }

    plan.push({
      candidateId: candidate.candidateId,
      parentSummaryUid: bestUid
    });
  }

  return plan;
}
