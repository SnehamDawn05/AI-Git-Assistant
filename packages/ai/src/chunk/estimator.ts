import { RepositoryFile } from "@repo/github";

import { CHARACTERS_PER_TOKEN, MAX_FILE_CONTENT_CHARS } from "./constants.js";

/**
 * Estimate the number of tokens for a string.
 */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / CHARACTERS_PER_TOKEN);
}

/**
 * Estimate the number of tokens for a repository file,
 * matching the truncation limit applied by the formatter.
 */
export function estimateFileTokens(file: RepositoryFile): number {
  const effectiveLength = Math.min(file.content.length, MAX_FILE_CONTENT_CHARS);
  return Math.ceil(effectiveLength / CHARACTERS_PER_TOKEN);
}

/**
 * Estimate the total number of characters.
 */
export function estimateCharacters(text: string): number {
  return text.length;
}
