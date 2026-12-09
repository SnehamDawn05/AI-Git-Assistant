import type { RepositoryContext } from "@repo/github";

import { formatChunkResult, type ChunkResult } from "../../chunk/index.js";

export function buildSummaryPrompt(
  repository: RepositoryContext,
  context: ChunkResult | string,
): string {
  const formattedContext =
    typeof context === "string" ? context : formatChunkResult(context);

  return `
Repository Name:
${repository.repositoryName}

Total Files:
${repository.totalFiles}

Repository Context:

${formattedContext}

Generate a comprehensive repository summary.

Rules for "modules":
- List each main module/package/directory in the repository.
- Every entry in "modules" MUST be formatted as "moduleName: short and concise explanation" (1-2 sentences describing what the module does and its role).

Rules for "flowchart":
- Provide a valid Mermaid flowchart ("flowchart TD" or "flowchart LR") illustrating the high-level architecture, key components, and data/request flow.
- Quote node labels that contain spaces, parentheses, or special characters (e.g. A["Web App (Next.js)"]).
- Return raw Mermaid syntax as a plain string WITHOUT markdown code fences (\`\`\`mermaid).

Return ONLY valid JSON where every array contains plain strings (and each "modules" entry uses "moduleName: short and concise explanation").

Example:

{
  "overview": "...",
  "architecture": "...",
  "flowchart": "flowchart TD\\n  A[\\"Client\\"] --> B[\\"API Server\\"]\\n  B --> C[\\"Database\\"]",
  "techStack": ["TypeScript", "Next.js"],
  "modules": ["apps/web: Next.js frontend handling authentication, dashboard UI, and analysis views."],
  "strengths": ["..."],
  "improvements": ["..."]
}
`;
}
