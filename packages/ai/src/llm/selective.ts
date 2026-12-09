import path from "path";

import type { RepositoryContext, RepositoryFile } from "@repo/github";

import {
  MAX_FILE_CONTENT_CHARS,
  estimateFileTokens,
  formatChunk,
  shouldSkipChunkFile,
} from "../chunk/index.js";

import { SELECTIVE_CONTEXT_TOKEN_BUDGET } from "./config.js";
import type { AnalysisMode } from "./mapreduce.js";

const SUMMARY_TIER3_MAX_RATIO = 0.15;
const SUMMARY_TIER4_MAX_RATIO = 0.25;

const ROOT_CONFIG_NAMES = new Set([
  "readme.md",
  "package.json",
  "tsconfig.json",
  "dockerfile",
  "docker-compose.yml",
  "docker-compose.yaml",
  "turbo.json",
  ".env.example",
  "cargo.toml",
  "go.mod",
  "pyproject.toml",
  "requirements.txt",
  "pom.xml",
  "build.gradle",
]);

const ENTRYPOINT_NAMES = new Set([
  "index.ts",
  "index.tsx",
  "index.js",
  "index.jsx",
  "main.ts",
  "main.tsx",
  "main.js",
  "main.jsx",
  "app.ts",
  "app.tsx",
  "app.js",
  "app.jsx",
  "server.ts",
  "server.js",
  "mod.ts",
  "lib.rs",
  "main.rs",
  "main.go",
  "main.py",
  "app.py",
]);

function normalizePath(p: string): string {
  return p.replaceAll("\\", "/");
}

function getModuleGroup(filePath: string): string {
  const parts = normalizePath(filePath).split("/").filter(Boolean);
  if (parts.length <= 1) return ".";
  if (parts.length === 2) return parts[0]!;
  return `${parts[0]}/${parts[1]}`;
}

function isRootReadme(filePath: string): boolean {
  return normalizePath(filePath).toLowerCase() === "readme.md";
}

function isRootOrConfig(filePath: string): boolean {
  const normalized = normalizePath(filePath).toLowerCase();
  const base = path.posix.basename(normalized);
  return (
    ROOT_CONFIG_NAMES.has(base) ||
    /\.config\.(ts|js|mjs|cjs)$/.test(base) ||
    base === "schema.prisma"
  );
}

function isEntrypoint(filePath: string): boolean {
  const base = path.posix.basename(normalizePath(filePath).toLowerCase());
  return (
    ENTRYPOINT_NAMES.has(base) || base === "route.ts" || base === "page.tsx"
  );
}

export interface SelectiveContextResult {
  formattedContext: string;
  selectedFileCount: number;
  estimatedTokens: number;
}

/**
 * Selects the highest-signal files (PR changed files, configs, entrypoints,
 * and round-robin module representatives) up to SELECTIVE_CONTEXT_TOKEN_BUDGET.
 */
export function selectRepositoryContext(
  repository: RepositoryContext,
  fileTree: string,
  priorityPaths: string[] = [],
  tokenBudget = SELECTIVE_CONTEXT_TOKEN_BUDGET,
  mode: AnalysisMode = "review",
): SelectiveContextResult {
  const prioritySet = new Set(priorityPaths.map(normalizePath));
  const priorityDirs = new Set(
    priorityPaths.map((p) => path.posix.dirname(normalizePath(p))),
  );

  // Keep PR-changed files even if they match skip rules; filter others.
  const candidateFiles = repository.files.filter(
    (f) =>
      prioritySet.has(normalizePath(f.path)) || !shouldSkipChunkFile(f.path),
  );
  const files = candidateFiles.length > 0 ? candidateFiles : repository.files;

  const selected: RepositoryFile[] = [];
  const selectedPaths = new Set<string>();
  let usedTokens = 0;

  const tryAdd = (file: RepositoryFile, force = false): number => {
    const norm = normalizePath(file.path);
    if (selectedPaths.has(norm)) return 0;

    const tokens = estimateFileTokens(file);
    if (!force && selected.length > 0 && usedTokens + tokens > tokenBudget) {
      return 0;
    }

    selected.push(file);
    selectedPaths.add(norm);
    usedTokens += tokens;
    return tokens;
  };

  const addTier = (
    predicate: (file: RepositoryFile) => boolean,
    maxTierTokens: number | null = null,
    initialTierTokens = 0,
  ) => {
    let tierTokens = initialTierTokens;
    for (const file of files) {
      if (!predicate(file)) continue;
      const tokens = estimateFileTokens(file);
      if (maxTierTokens !== null && tierTokens + tokens > maxTierTokens) {
        continue;
      }
      tierTokens += tryAdd(file);
    }
  };

  // Tier 1: Exact PR changed files (always included)
  for (const file of files) {
    if (prioritySet.has(normalizePath(file.path))) {
      tryAdd(file, true);
    }
  }

  // Tier 2: Sibling files in PR-changed directories
  if (priorityDirs.size > 0) {
    addTier((file) =>
      priorityDirs.has(path.posix.dirname(normalizePath(file.path))),
    );
  }

  // Tier 3: Root manifests, configs, and README (summary: force root README, cap tier at 15%)
  let tier3InitialTokens = 0;
  if (mode === "summary") {
    for (const file of files) {
      if (isRootReadme(file.path)) {
        tier3InitialTokens += tryAdd(file, true);
      }
    }
  }
  addTier(
    (file) => isRootOrConfig(file.path),
    mode === "summary" ? tokenBudget * SUMMARY_TIER3_MAX_RATIO : null,
    tier3InitialTokens,
  );

  // Tier 4: Key entrypoints (summary: cap tier at 25%)
  addTier(
    (file) => isEntrypoint(file.path),
    mode === "summary" ? tokenBudget * SUMMARY_TIER4_MAX_RATIO : null,
  );

  // Tier 5: Round-robin representative files across module groups
  const groups = new Map<string, RepositoryFile[]>();
  for (const file of files) {
    const norm = normalizePath(file.path);
    if (selectedPaths.has(norm)) continue;
    const group = getModuleGroup(norm);
    const list = groups.get(group) ?? [];
    list.push(file);
    groups.set(group, list);
  }

  let addedInRound = true;
  while (addedInRound && usedTokens < tokenBudget) {
    addedInRound = false;
    for (const list of groups.values()) {
      const next = list.shift();
      if (next && tryAdd(next) > 0) {
        addedInRound = true;
      }
    }
  }

  const chunkFiles = selected.map((file) => ({
    ...file,
    estimatedTokens: estimateFileTokens(file),
    characters: Math.min(file.content.length, MAX_FILE_CONTENT_CHARS),
  }));

  const body = formatChunk({
    id: 1,
    files: chunkFiles,
    estimatedTokens: usedTokens,
    estimatedCharacters: chunkFiles.reduce((s, f) => s + f.characters, 0),
  });

  return {
    formattedContext: `Full Repository File List:\n${fileTree}\n\nSelected Key Files (${selected.length} of ${repository.files.length} files):\n${body}`,
    selectedFileCount: selected.length,
    estimatedTokens: usedTokens,
  };
}
