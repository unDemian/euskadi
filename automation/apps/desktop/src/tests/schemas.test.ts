import { describe, expect, it } from "vitest";
import {
  HISTORY_RUN_LIMIT_DEFAULT,
  HISTORY_RUN_LIMIT_MAX,
  historyQuerySchema,
  runImportRequestSchema
} from "@shared/schemas";

describe("runImportRequestSchema", () => {
  it("accepts valid payload", () => {
    const parsed = runImportRequestSchema.parse({
      mppPath: "C:/project/sample.mpp",
      sourcePaths: ["C:/docs/a.pdf"],
      cloudOcrEnabled: true
    });

    expect(parsed.sourcePaths).toHaveLength(1);
  });

  it("rejects empty source list", () => {
    expect(() =>
      runImportRequestSchema.parse({
        mppPath: "C:/project/sample.mpp",
        sourcePaths: [],
        cloudOcrEnabled: true
      })
    ).toThrow();
  });

  it("rejects multiple source files", () => {
    expect(() =>
      runImportRequestSchema.parse({
        mppPath: "C:/project/sample.mpp",
        sourcePaths: ["C:/docs/a.pdf", "C:/docs/b.pdf"],
        cloudOcrEnabled: true
      })
    ).toThrow();
  });

  it("rejects unsupported source extension", () => {
    expect(() =>
      runImportRequestSchema.parse({
        mppPath: "C:/project/sample.mpp",
        sourcePaths: ["C:/docs/a.txt"],
        cloudOcrEnabled: true
      })
    ).toThrow();
  });
});

describe("historyQuerySchema", () => {
  it("uses default limit when omitted", () => {
    const parsed = historyQuerySchema.parse({});
    expect(parsed.limit).toBe(HISTORY_RUN_LIMIT_DEFAULT);
  });

  it("clamps limit above max", () => {
    const parsed = historyQuerySchema.parse({ limit: HISTORY_RUN_LIMIT_MAX + 1 });
    expect(parsed.limit).toBe(HISTORY_RUN_LIMIT_MAX);
  });

  it("rejects limit below minimum", () => {
    expect(() => historyQuerySchema.parse({ limit: 0 })).toThrow();
  });
});
