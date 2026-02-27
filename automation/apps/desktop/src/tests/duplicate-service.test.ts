import { describe, expect, it } from "vitest";
import { evaluateDuplicates } from "@main/services/duplicate-service";

describe("evaluateDuplicates", () => {
  it("returns prompts when duplicate decision is missing", () => {
    const evaluation = evaluateDuplicates({
      candidates: [
        {
          candidateId: "c1",
          sourceFileId: "f1",
          name: "Kickoff",
          start: "2026-01-01",
          finish: "2026-01-02",
          resources: ["Alice"],
          confidence: 0.8
        }
      ],
      existingTasks: [
        {
          uid: "42",
          name: "Kickoff",
          start: "2026-01-01",
          finish: "2026-01-03"
        }
      ]
    });

    expect(evaluation.prompts).toHaveLength(1);
    expect(evaluation.accepted).toHaveLength(0);
  });

  it("skips duplicate when decision is skip", () => {
    const evaluation = evaluateDuplicates({
      candidates: [
        {
          candidateId: "c1",
          sourceFileId: "f1",
          name: "Kickoff",
          start: "2026-01-01",
          finish: "2026-01-02",
          resources: ["Alice"],
          confidence: 0.8
        }
      ],
      existingTasks: [
        {
          uid: "42",
          name: "Kickoff",
          start: "2026-01-01",
          finish: "2026-01-03"
        }
      ],
      resolutions: [
        {
          candidateId: "c1",
          decision: "skip"
        }
      ]
    });

    expect(evaluation.prompts).toHaveLength(0);
    expect(evaluation.accepted).toHaveLength(0);
    expect(evaluation.skippedCount).toBe(1);
  });

  it("marks candidate for update when decision is update_existing", () => {
    const evaluation = evaluateDuplicates({
      candidates: [
        {
          candidateId: "c1",
          sourceFileId: "f1",
          name: "Kickoff",
          start: "2026-01-01",
          finish: "2026-01-02",
          resources: ["Alice"],
          confidence: 0.8
        }
      ],
      existingTasks: [
        {
          uid: "42",
          name: "Kickoff",
          start: "2026-01-01",
          finish: "2026-01-03"
        }
      ],
      resolutions: [
        {
          candidateId: "c1",
          decision: "update_existing"
        }
      ]
    });

    expect(evaluation.prompts).toHaveLength(0);
    expect(evaluation.accepted).toHaveLength(1);
    expect(evaluation.accepted[0]?.updateTargetUid).toBe("42");
  });
});
