import type { PRContext, RepositoryContext } from "@repo/github";

import { chunkRepository } from "../chunk/index.js";

import { generateText } from "./client.js";
import { prepareRepositoryContext } from "./mapreduce.js";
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
): Promise<SummaryResult> {
  console.log("🧠 Chunking repository...");

  const chunkResult = chunkRepository(repository);

  console.log(
    `📦 ${chunkResult.metadata.totalChunks} chunk(s), ${chunkResult.metadata.totalEstimatedTokens} estimated tokens`,
  );

  const context = await prepareRepositoryContext(
    repository,
    chunkResult,
    "summary",
  );

  const prompt = `
${buildSystemPrompt()}

${buildSummaryPrompt(repository, context)}
`;

  console.log("🤖 Sending final summary request to LLM...");

  const response = await withRetry(() => generateText(prompt));

  console.log("✅ LLM response received");

  return parseSummaryResult(response);
}

/**
 * Generates a README using single-pass or hybrid Map-Reduce.
 */
export async function generateReadme(
  repository: RepositoryContext,
): Promise<ReadmeResult> {
  console.log("🧠 Chunking repository...");

  const chunkResult = chunkRepository(repository);

  console.log(
    `📦 ${chunkResult.metadata.totalChunks} chunk(s), ${chunkResult.metadata.totalEstimatedTokens} estimated tokens`,
  );

  const context = await prepareRepositoryContext(
    repository,
    chunkResult,
    "readme",
  );

  const prompt = `
${buildSystemPrompt()}

${buildReadmePrompt(repository, context)}
`;

  console.log("🤖 Sending final README request to LLM...");

  const response = await withRetry(() => generateText(prompt));

  console.log("✅ LLM response received");

  return parseReadmeResult(response);
}

/**
 * Reviews a pull request using single-pass or hybrid Map-Reduce.
 */
export async function reviewPullRequest(
  repository: RepositoryContext,
  pr: PRContext,
): Promise<ReviewResult> {
  console.log("🧠 Chunking repository...");

  const chunkResult = chunkRepository(repository);

  console.log(
    `📦 ${chunkResult.metadata.totalChunks} chunk(s), ${chunkResult.metadata.totalEstimatedTokens} estimated tokens`,
  );

  const context = await prepareRepositoryContext(
    repository,
    chunkResult,
    "review",
  );

  const prompt = `
${buildSystemPrompt()}

${buildReviewPrompt(repository, pr, context)}
`;

  console.log("🤖 Sending final PR review request to LLM...");

  const response = await withRetry(() => generateText(prompt));

  console.log("✅ LLM response received");

  return parseReviewResult(response);
}
