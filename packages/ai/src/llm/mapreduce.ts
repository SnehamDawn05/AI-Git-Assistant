import type { RepositoryContext } from "@repo/github";

import {
  estimateTokens,
  formatChunk,
  formatChunkResult,
  type ChunkResult,
  type RepositoryChunk,
} from "../chunk/index.js";

import { generateText } from "./client.js";
import {
  MAP_CONCURRENCY,
  MAP_REQUEST_DELAY_MS,
  SINGLE_PASS_TOKEN_THRESHOLD,
} from "./config.js";
import { buildSystemPrompt } from "./prompts/index.js";
import { isDailyQuotaError, withRetry } from "./retry.js";
import { selectRepositoryContext } from "./selective.js";

export type AnalysisMode = "summary" | "readme" | "review";

export interface ProgressEvent {
  stage: string;
  percent: number;
}

export type ProgressCallback = (event: ProgressEvent) => void | Promise<void>;

function buildFileTree(repository: RepositoryContext, limit = 400): string {
  const paths = repository.files.map((f) => f.path);
  const shown = paths.slice(0, limit).join("\n");
  if (paths.length > limit) {
    return `${shown}\n... (${paths.length - limit} more files)`;
  }
  return shown;
}

function buildChunkMapPrompt(
  repository: RepositoryContext,
  chunk: RepositoryChunk,
  totalChunks: number,
  fileTree: string,
  mode: AnalysisMode,
): string {
  const focusNote =
    mode === "review"
      ? "Focus on architecture, exported APIs, data flow, and potential bugs/security/performance patterns relevant to code reviews."
      : "Focus on module responsibilities (with a concise 1-2 sentence explanation per module), tech stack/dependencies, scripts/configs, strengths, and areas for improvement.";

  return `
${buildSystemPrompt()}

You are analyzing chunk ${chunk.id} of ${totalChunks} from repository "${repository.repositoryName}".

Full Repository File List:
${fileTree}

Chunk ${chunk.id} Files:
${formatChunk(chunk)}

Extract concise, factual technical notes from ONLY the files in Chunk ${chunk.id}.
${focusNote}

Return concise bullet points in plain markdown covering:
- Modules & file paths (with a short 1-2 sentence explanation of what each does)
- Technologies, frameworks, and key dependencies used
- Key exported functions/classes/endpoints or scripts
- Notable strengths, patterns, or potential issues/improvements

Keep it factual and compact (under 350 words). Do NOT return JSON.
`;
}

function buildBatchReducePrompt(
  repositoryName: string,
  batchSummaries: string[],
): string {
  return `
${buildSystemPrompt()}

Merge and condense the following partial repository chunk notes for "${repositoryName}" into a single compact technical digest.
Preserve all exact module names (with short 1-2 sentence explanations), file paths, technologies, strengths, and issues/improvements without repetition.

${batchSummaries.join("\n\n---\n\n")}
`;
}

async function mapChunks(
  repository: RepositoryContext,
  chunkResult: ChunkResult,
  mode: AnalysisMode,
  onProgress?: ProgressCallback,
): Promise<string[]> {
  const fileTree = buildFileTree(repository);
  const chunks = [...chunkResult.chunks].sort((a, b) => a.id - b.id);
  const results: Array<string | null> = new Array(chunks.length).fill(null);
  let nextIndex = 0;
  let completedCount = 0;
  let abortedError: unknown;
  let lastError: unknown;

  await onProgress?.({
    stage: `Analyzing 0 of ${chunks.length} chunks...`,
    percent: 35,
  });

  const worker = async () => {
    while (nextIndex < chunks.length && !abortedError) {
      const idx = nextIndex++;
      const chunk = chunks[idx]!;
      const prompt = buildChunkMapPrompt(
        repository,
        chunk,
        chunks.length,
        fileTree,
        mode,
      );

      try {
        const text = await withRetry(() =>
          generateText(prompt, { maxTokens: 1200 }),
        );
        results[idx] = `## Chunk ${chunk.id} Notes\n${text.trim()}`;
        completedCount++;
        console.log(
          `🧩 Chunk ${chunk.id}/${chunks.length} completed (${completedCount}/${chunks.length})`,
        );
        const percent = 35 + Math.round((completedCount / chunks.length) * 45);
        await onProgress?.({
          stage: `Analyzing chunk ${completedCount} of ${chunks.length}...`,
          percent,
        });
      } catch (error) {
        lastError = error;
        if (isDailyQuotaError(error)) {
          abortedError = error;
          console.error(
            `🛑 Daily free-tier quota exceeded at chunk ${chunk.id}/${chunks.length}; aborting remaining chunks.`,
          );
          break;
        }
        completedCount++;
        console.warn(
          `⚠️ Chunk ${chunk.id}/${chunks.length} failed after retries; skipping (${completedCount}/${chunks.length}).`,
          error,
        );
      }

      if (
        MAP_REQUEST_DELAY_MS > 0 &&
        nextIndex < chunks.length &&
        !abortedError
      ) {
        await new Promise((resolve) =>
          setTimeout(resolve, MAP_REQUEST_DELAY_MS),
        );
      }
    }
  };

  const concurrency = Math.min(MAP_CONCURRENCY, chunks.length);
  await Promise.all(Array.from({ length: concurrency }, () => worker()));

  if (abortedError) {
    throw abortedError instanceof Error
      ? abortedError
      : new Error("OpenRouter daily free-tier quota exceeded.");
  }

  const successful = results.filter((r): r is string => Boolean(r));
  if (successful.length === 0) {
    throw lastError instanceof Error
      ? lastError
      : new Error("All chunk summarization requests failed.");
  }

  return successful;
}

async function hierarchicalReduce(
  repositoryName: string,
  notes: string[],
): Promise<string> {
  let current = notes;

  while (
    current.length > 1 &&
    estimateTokens(current.join("\n\n")) > SINGLE_PASS_TOKEN_THRESHOLD
  ) {
    const batches: string[][] = [];
    let batch: string[] = [];
    let batchTokens = 0;

    for (const note of current) {
      const tokens = estimateTokens(note);
      if (
        batch.length > 0 &&
        batchTokens + tokens > SINGLE_PASS_TOKEN_THRESHOLD
      ) {
        batches.push(batch);
        batch = [];
        batchTokens = 0;
      }
      batch.push(note);
      batchTokens += tokens;
    }

    if (batch.length > 0) {
      batches.push(batch);
    }

    // If a single note alone exceeds the threshold and no batching reduced count, stop.
    if (batches.length >= current.length) {
      break;
    }

    const condensed: string[] = [];
    for (const b of batches) {
      const text = await withRetry(() =>
        generateText(buildBatchReducePrompt(repositoryName, b), {
          maxTokens: 1500,
        }),
      );
      condensed.push(text.trim());
    }
    current = condensed;
  }

  return current.join("\n\n");
}

/**
 * Prepares repository context for the final prompt.
 * - Small/medium repos (<= 25k tokens): single-pass full context.
 * - Large repos (> 25k tokens): Selective Context (~20k token budget) in 1 call,
 *   falling back to Map-Reduce only if the selected core files still exceed 25k tokens.
 */
export async function prepareRepositoryContext(
  repository: RepositoryContext,
  chunkResult: ChunkResult,
  mode: AnalysisMode,
  onProgress?: ProgressCallback,
  priorityPaths: string[] = [],
): Promise<string> {
  if (
    chunkResult.metadata.totalEstimatedTokens <= SINGLE_PASS_TOKEN_THRESHOLD
  ) {
    await onProgress?.({
      stage: "Analyzing codebase...",
      percent: 55,
    });
    return formatChunkResult(chunkResult);
  }

  const fileTree = buildFileTree(repository);
  const selective = selectRepositoryContext(
    repository,
    fileTree,
    priorityPaths,
    undefined,
    mode,
  );

  if (
    selective.selectedFileCount > 0 &&
    selective.estimatedTokens <= SINGLE_PASS_TOKEN_THRESHOLD
  ) {
    console.log(
      `🎯 Selective Context: ${selective.selectedFileCount}/${repository.files.length} key files (${selective.estimatedTokens} tokens) — running in 1 request`,
    );
    await onProgress?.({
      stage: `Analyzing ${selective.selectedFileCount} key files...`,
      percent: 55,
    });
    return selective.formattedContext;
  }

  console.log(
    `🗺️ Large repo (${chunkResult.metadata.totalEstimatedTokens} tokens > ${SINGLE_PASS_TOKEN_THRESHOLD}). Running Map-Reduce across ${chunkResult.metadata.totalChunks} chunks...`,
  );

  const chunkNotes = await mapChunks(repository, chunkResult, mode, onProgress);

  await onProgress?.({
    stage: "Condensing chunk analyses...",
    percent: 82,
  });

  const reducedNotes = await hierarchicalReduce(
    repository.repositoryName,
    chunkNotes,
  );

  return `Full Repository File List:\n${fileTree}\n\nCondensed Chunk Analyses:\n${reducedNotes}`;
}
