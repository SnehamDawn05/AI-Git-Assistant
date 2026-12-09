import type { PRContext, RepositoryContext } from "@repo/github";

import { chunkRepository } from "../chunk/index.js";

import { generateText } from "./client.js";
import {
  prepareRepositoryContext,
  type ProgressCallback,
} from "./mapreduce.js";
import {
  parseReadmeResult,
  parseReviewResult,
  parseSummaryResult,
} from "./parser.js";
import {
  buildReadmePrompt,
  buildReviewPrompt,
  buildSummaryPrompt,
  buildSystemPrompt,
} from "./prompts/index.js";
import { withRetry } from "./retry.js";
import type { ReadmeResult, ReviewResult, SummaryResult } from "./types";

/**
 * Generates a repository summary using single-pass or hybrid Map-Reduce.
 */
export async function generateSummary(
  repository: RepositoryContext,
  onProgress?: ProgressCallback,
): Promise<SummaryResult> {
  console.log("🧠 Chunking repository...");
  await onProgress?.({ stage: "Chunking repository...", percent: 32 });

  const chunkResult = chunkRepository(repository);

  console.log(
    `📦 ${chunkResult.metadata.totalChunks} chunk(s), ${chunkResult.metadata.totalEstimatedTokens} estimated tokens`,
  );

  const context = await prepareRepositoryContext(
    repository,
    chunkResult,
    "summary",
    onProgress,
  );

  const prompt = `
${buildSystemPrompt()}

${buildSummaryPrompt(repository, context)}
`;

  console.log("🤖 Sending final summary request to LLM...");
  await onProgress?.({ stage: "Synthesizing final summary...", percent: 88 });

  return withRetry(async () => {
    const response = await generateText(prompt);
    console.log("✅ LLM response received");
    return parseSummaryResult(response);
  });
}

/**
 * Generates a README using single-pass or hybrid Map-Reduce.
 */
export async function generateReadme(
  repository: RepositoryContext,
  onProgress?: ProgressCallback,
): Promise<ReadmeResult> {
  console.log("🧠 Chunking repository...");
  await onProgress?.({ stage: "Chunking repository...", percent: 32 });

  const chunkResult = chunkRepository(repository);

  console.log(
    `📦 ${chunkResult.metadata.totalChunks} chunk(s), ${chunkResult.metadata.totalEstimatedTokens} estimated tokens`,
  );

  const context = await prepareRepositoryContext(
    repository,
    chunkResult,
    "readme",
    onProgress,
  );

  const prompt = `
${buildSystemPrompt()}

${buildReadmePrompt(repository, context)}
`;

  console.log("🤖 Sending final README request to LLM...");
  await onProgress?.({ stage: "Generating final README...", percent: 88 });

  return withRetry(async () => {
    const response = await generateText(prompt);
    console.log("✅ LLM response received");
    return parseReadmeResult(response);
  });
}

/**
 * Reviews a pull request using single-pass or hybrid Map-Reduce.
 */
export async function reviewPullRequest(
  repository: RepositoryContext,
  pr: PRContext,
  onProgress?: ProgressCallback,
): Promise<ReviewResult> {
  console.log("🧠 Chunking repository...");
  await onProgress?.({ stage: "Chunking repository...", percent: 32 });

  const chunkResult = chunkRepository(repository);

  console.log(
    `📦 ${chunkResult.metadata.totalChunks} chunk(s), ${chunkResult.metadata.totalEstimatedTokens} estimated tokens`,
  );

  const context = await prepareRepositoryContext(
    repository,
    chunkResult,
    "review",
    onProgress,
    pr.files.map((file) => file.path),
  );

  const prompt = `
${buildSystemPrompt()}

${buildReviewPrompt(repository, pr, context)}
`;

  console.log("🤖 Sending final PR review request to LLM...");
  await onProgress?.({
    stage: "Finalizing pull request review...",
    percent: 88,
  });

  return withRetry(async () => {
    const response = await generateText(prompt);
    console.log("✅ LLM response received");
    return parseReviewResult(response);
  });
}
