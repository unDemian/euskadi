import { GENERIC_USER_ERROR_MESSAGE } from "@shared/error-messages";
import { logger, recordFailure } from "./logger";

interface ErrorLike {
  name?: string;
  message?: string;
  stack?: string;
}

function normalizeError(error: unknown): { name: string; message: string; stack?: string } {
  if (error instanceof Error) {
    return {
      name: error.name,
      message: error.message,
      stack: error.stack
    };
  }

  if (typeof error === "object" && error !== null) {
    const candidate = error as ErrorLike;
    return {
      name: candidate.name ?? "Error",
      message: candidate.message ?? String(error),
      stack: candidate.stack
    };
  }

  return {
    name: "Error",
    message: String(error)
  };
}

export function logFailureWithContext(input: {
  source: string;
  message: string;
  error: unknown;
  details?: unknown;
  level?: "warn" | "error" | "fatal";
}): void {
  const normalizedError = normalizeError(input.error);
  const payload = {
    ...(typeof input.details === "object" && input.details !== null ? input.details as Record<string, unknown> : {}),
    error: normalizedError
  };

  if (input.level === "warn") {
    logger.warn(input.message, payload);
  } else {
    logger.error(input.message, payload);
  }

  recordFailure({
    source: input.source,
    level: input.level ?? "error",
    message: input.message,
    details: payload
  });
}

export function toUserFacingError(
  input: {
    source: string;
    message: string;
    error: unknown;
    details?: unknown;
    level?: "warn" | "error" | "fatal";
  },
  userMessage = GENERIC_USER_ERROR_MESSAGE
): Error {
  logFailureWithContext(input);
  return new Error(userMessage);
}
