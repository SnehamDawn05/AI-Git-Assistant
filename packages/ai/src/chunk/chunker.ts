import type { RepositoryContext } from "@repo/github";

import { estimateFileTokens } from "./estimator.js";
import { MAX_CHUNK_TOKENS, MAX_FILE_CONTENT_CHARS } from "./constants.js";
import type {
  ChunkFile,
  ChunkMetadata,
  ChunkResult,
  RepositoryChunk,
} from "./types";

const IGNORED_LOCKFILES = new Set([
  "package-lock.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "bun.lockb",
  "bun.lock",
]);

export function shouldSkipChunkFile(filePath: string): boolean {
  const normalized = filePath.replaceAll("\\", "/").toLowerCase();
  const fileName = normalized.split("/").pop() ?? normalized;

  if (IGNORED_LOCKFILES.has(fileName) || fileName === "changelog.md") {
    return true;
  }

  if (
    normalized.includes("/test/") ||
    normalized.includes("/tests/") ||
    normalized.includes("/__tests__/") ||
    normalized.includes("/__snapshots__/") ||
    /\.(test|spec)\.[^.]+$/.test(fileName) ||
    fileName.endsWith(".snap")
  ) {
    return true;
  }

  if (
    fileName.endsWith(".min.js") ||
    fileName.endsWith(".min.css") ||
    fileName.endsWith(".map") ||
    fileName.endsWith(".d.ts")
  ) {
    return true;
  }

  return false;
}

/**
 * Splits a RepositoryContext into AI-friendly chunks.
 */
export function chunkRepository(repository: RepositoryContext): ChunkResult {
  const chunks: RepositoryChunk[] = [];
  const filtered = repository.files.filter(
    (file) => !shouldSkipChunkFile(file.path),
  );
  const filesToChunk = filtered.length > 0 ? filtered : repository.files;

  let currentChunk: RepositoryChunk = createChunk(1);

  for (const file of filesToChunk) {
    const estimatedTokens = estimateFileTokens(file);

    const chunkFile: ChunkFile = {
      ...file,
      estimatedTokens,
      characters: Math.min(file.content.length, MAX_FILE_CONTENT_CHARS),
    };

    // If adding this file exceeds the chunk limit,
    // finish the current chunk and start a new one.
    if (
      currentChunk.files.length > 0 &&
      currentChunk.estimatedTokens + estimatedTokens > MAX_CHUNK_TOKENS
    ) {
      chunks.push(currentChunk);

      currentChunk = createChunk(chunks.length + 1);
    }

    currentChunk.files.push(chunkFile);

    currentChunk.estimatedTokens += estimatedTokens;

    currentChunk.estimatedCharacters += chunkFile.characters;
  }

  // Push the last chunk
  if (currentChunk.files.length > 0) {
    chunks.push(currentChunk);
  }

  const metadata: ChunkMetadata = {
    repositoryName: repository.repositoryName,
    totalChunks: chunks.length,

    totalEstimatedTokens: chunks.reduce(
      (sum, chunk) => sum + chunk.estimatedTokens,
      0,
    ),

    totalCharacters: chunks.reduce(
      (sum, chunk) => sum + chunk.estimatedCharacters,
      0,
    ),
  };

  return {
    repository,
    chunks,
    metadata,
  };
}

/**
 * Creates an empty chunk.
 */
function createChunk(id: number): RepositoryChunk {
  return {
    id,

    files: [],

    estimatedTokens: 0,

    estimatedCharacters: 0,
  };
}
