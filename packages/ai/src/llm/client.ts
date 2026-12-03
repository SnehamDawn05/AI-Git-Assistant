import {
  OPENROUTER_BASE_URL,
  OPENROUTER_GENERATION_CONFIG,
  OPENROUTER_MODEL,
  getOpenRouterApiKey,
} from "./config.js";

interface OpenRouterResponse {
  choices?: Array<{
    message?: {
      content?: string | null;
    };
  }>;
  error?: {
    message?: string;
    code?: number | string;
  };
}

export class OpenRouterError extends Error {
  status?: number;
  retryAfterMs?: number;

  constructor(message: string, status?: number, retryAfterMs?: number) {
    super(message);
    this.name = "OpenRouterError";
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

function parseRetryAfterMs(header: string | null): number | undefined {
  if (!header) return undefined;
  const seconds = Number(header);
  if (!Number.isNaN(seconds) && seconds >= 0) {
    return Math.ceil(seconds * 1000);
  }
  const dateMs = Date.parse(header);
  if (!Number.isNaN(dateMs)) {
    return Math.max(0, dateMs - Date.now());
  }
  return undefined;
}

export interface GenerateTextOptions {
  maxTokens?: number;
}

/**
 * Sends a prompt to OpenRouter and returns the raw text response.
 */
export async function generateText(
  prompt: string,
  options?: GenerateTextOptions,
): Promise<string> {
  const response = await fetch(`${OPENROUTER_BASE_URL}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${getOpenRouterApiKey()}`,
      "Content-Type": "application/json",
      "HTTP-Referer":
        process.env.OPENROUTER_SITE_URL ?? "http://localhost:3000",
      "X-Title": process.env.OPENROUTER_APP_NAME ?? "AI Git Assistant",
    },
    body: JSON.stringify({
      model: OPENROUTER_MODEL,
      messages: [{ role: "user", content: prompt }],
      ...OPENROUTER_GENERATION_CONFIG,
      ...(options?.maxTokens !== undefined
        ? { max_tokens: options.maxTokens }
        : {}),
    }),
  });

  if (!response.ok) {
    const errorBody = await response.text().catch(() => "");
    const retryAfterMs = parseRetryAfterMs(response.headers.get("retry-after"));
    throw new OpenRouterError(
      `OpenRouter API request failed (${response.status} ${response.statusText})${errorBody ? `: ${errorBody}` : ""}`,
      response.status,
      retryAfterMs,
    );
  }

  const data = (await response.json()) as OpenRouterResponse;

  if (data.error) {
    const status =
      typeof data.error.code === "number" ? data.error.code : undefined;
    throw new OpenRouterError(
      `OpenRouter API error: ${data.error.message ?? JSON.stringify(data.error)}`,
      status,
    );
  }

  const content = data.choices?.[0]?.message?.content?.trim() ?? "";

  if (!content) {
    throw new OpenRouterError("OpenRouter returned an empty response.");
  }

  return content;
}
