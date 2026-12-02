import { OpenRouterError } from "./client.js";

export function isDailyQuotaError(error: unknown): boolean {
  if (error instanceof OpenRouterError) {
    return (
      error.message.includes("openrouter_free_tier_daily") ||
      error.message.includes("free-models-per-day")
    );
  }
  return false;
}

function isNonRetryable(error: unknown): boolean {
  if (isDailyQuotaError(error)) {
    return true;
  }
  if (error instanceof OpenRouterError && error.status !== undefined) {
    // Retry 408 (timeout), 429 (rate limit), and 5xx; fail fast on other 4xx.
    return (
      error.status >= 400 &&
      error.status < 500 &&
      error.status !== 408 &&
      error.status !== 429
    );
  }
  return false;
}

/**
 * Retries an async operation with exponential backoff, jitter, and Retry-After support.
 */
export async function withRetry<T>(
  operation: () => Promise<T>,
  retries = 4,
): Promise<T> {
  let lastError: unknown;

  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;

      if (attempt === retries || isNonRetryable(error)) {
        break;
      }

      const retryAfterMs =
        error instanceof OpenRouterError ? error.retryAfterMs : undefined;
      const exponentialMs = Math.min(2000 * 2 ** (attempt - 1), 16000);
      const jitterMs = Math.floor(Math.random() * 500);
      const delayMs = retryAfterMs ?? exponentialMs + jitterMs;

      console.warn(
        `LLM request failed (attempt ${attempt}/${retries}). Retrying in ${delayMs}ms...`,
      );

      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }

  throw lastError;
}
