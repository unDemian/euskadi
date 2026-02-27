import { randomUUID } from "node:crypto";
import path from "node:path";
import type { TaskCandidate } from "@shared/types";

const DATE_PATTERN = /\d{4}-\d{2}-\d{2}/;

function toIsoDate(input: string | undefined): string | undefined {
  if (!input) {
    return undefined;
  }
  const match = input.match(DATE_PATTERN);
  if (!match) {
    return undefined;
  }
  const date = new Date(match[0]);
  if (Number.isNaN(date.getTime())) {
    return undefined;
  }
  return date.toISOString().slice(0, 10);
}

function parseResources(input: string | undefined): string[] {
  if (!input) {
    return [];
  }
  return input
    .split(/[,/;]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function parseLine(line: string): {
  name?: string;
  start?: string;
  finish?: string;
  resources?: string[];
} {
  const parts = line
    .split(/\||\t|;/)
    .map((part) => part.trim())
    .filter(Boolean);

  if (parts.length === 0) {
    return {};
  }

  if (parts.length === 1) {
    return { name: parts[0] };
  }

  const [name, startRaw, finishRaw, resourcesRaw] = parts;
  const start = toIsoDate(startRaw);
  const finish = toIsoDate(finishRaw);
  const resources = parseResources(resourcesRaw);

  return {
    name,
    start,
    finish,
    resources
  };
}

export function normalizeTaskCandidates(text: string, sourceFileId: string, sourcePath: string): TaskCandidate[] {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .slice(0, 300);

  const placementHint = path.basename(sourcePath, path.extname(sourcePath)).replace(/[_-]+/g, " ");

  return lines.map((line) => {
    const parsed = parseLine(line);
    let confidence = 0.45;

    if (parsed.name) {
      confidence += 0.2;
    }
    if (parsed.start && parsed.finish) {
      confidence += 0.2;
    }
    if (parsed.resources && parsed.resources.length > 0) {
      confidence += 0.15;
    }

    return {
      candidateId: randomUUID(),
      sourceFileId,
      name: parsed.name,
      start: parsed.start,
      finish: parsed.finish,
      resources: parsed.resources,
      confidence: Math.min(confidence, 0.98),
      placementHint
    } satisfies TaskCandidate;
  });
}
