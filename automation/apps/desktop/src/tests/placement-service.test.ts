import { describe, expect, it } from "vitest";
import { FALLBACK_SUMMARY_UID, buildPlacementPlan } from "@main/services/placement-service";

describe("buildPlacementPlan", () => {
  it("matches by token overlap", () => {
    const plan = buildPlacementPlan(
      [
        {
          candidateId: "c1",
          sourceFileId: "f1",
          name: "Electrical layout",
          placementHint: "electrical works",
          confidence: 0.8
        }
      ],
      [
        { uid: "10", name: "Electrical" },
        { uid: "11", name: "Civil" }
      ]
    );

    expect(plan[0]?.parentSummaryUid).toBe("10");
  });

  it("falls back when no match", () => {
    const plan = buildPlacementPlan(
      [
        {
          candidateId: "c2",
          sourceFileId: "f1",
          name: "Unrelated",
          placementHint: "zebra topic",
          confidence: 0.8
        }
      ],
      [{ uid: "10", name: "Electrical" }]
    );

    expect(plan[0]?.parentSummaryUid).toBe(FALLBACK_SUMMARY_UID);
  });
});
