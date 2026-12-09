import type { ReadmeResult, ReviewResult, SummaryResult } from "./types";

/**
 * LLMs sometimes wrap JSON inside
 * ```json
 * ...
 * ```
 * Remove the code fences before parsing.
 */
function extractJson(text: string): string {
  const cleaned = text
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();

  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start !== -1 && end !== -1 && end > start) {
    return cleaned.slice(start, end + 1);
  }
  return cleaned;
}

function stripMermaidFences(diagram: string): string {
  return diagram
    .replace(/^```(?:mermaid)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
}

export function parseSummaryResult(response: string): SummaryResult {
  const parsed = JSON.parse(extractJson(response)) as SummaryResult;
  if (typeof parsed.flowchart === "string") {
    const cleaned = stripMermaidFences(parsed.flowchart);
    parsed.flowchart = cleaned || undefined;
  }
  return parsed;
}

export function parseReadmeResult(response: string): ReadmeResult {
  return {
    markdown: response.trim(),
  };
}

export function parseReviewResult(response: string): ReviewResult {
  return JSON.parse(extractJson(response)) as ReviewResult;
}
