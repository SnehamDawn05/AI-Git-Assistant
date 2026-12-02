/**
 * Approximate number of characters per token.
 *
 * This is a widely used heuristic for modern LLMs.
 */
export const CHARACTERS_PER_TOKEN = 4;

/**
 * Maximum characters included per file in a formatted chunk.
 */
export const MAX_FILE_CONTENT_CHARS = 12000;

/**
 * Maximum tokens allowed in a single chunk.
 *
 * Keeping this at 18k leaves room for prompts, file tree context,
 * and the model's response even on 32k-context free models.
 */
export const MAX_CHUNK_TOKENS = 18000;

/**
 * Maximum characters allowed in a chunk.
 */
export const MAX_CHUNK_CHARACTERS = MAX_CHUNK_TOKENS * CHARACTERS_PER_TOKEN;
