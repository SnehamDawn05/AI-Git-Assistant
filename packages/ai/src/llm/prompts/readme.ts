import type { RepositoryContext } from "@repo/github";

import { formatChunkResult, type ChunkResult } from "../../chunk/index.js";

export function buildReadmePrompt(
  repository: RepositoryContext,
  context: ChunkResult | string,
): string {
  const formattedContext =
    typeof context === "string" ? context : formatChunkResult(context);

  return `
Repository Name:
${repository.repositoryName}

Repository Context:

${formattedContext}

Generate a professional README.md for this repository.

The README should include:

# Project Title

## Overview

## Features

## Tech Stack

## Architecture

Include a valid Mermaid flowchart (\`\`\`mermaid ... \`\`\`) in this section showing the high-level architecture and data/request flow. Quote node labels containing spaces or special characters (e.g. \`A["Web App"]\`).

## Folder Structure

## Installation

## Usage

## Scripts

## Contributing

## License

Return ONLY markdown.

Do not wrap the entire README in triple backticks (only use triple backticks for code blocks and the Mermaid diagram inside the markdown).
`;
}
