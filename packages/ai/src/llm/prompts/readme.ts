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

## Folder Structure

## Installation

## Usage

## Scripts

## Contributing

## License

Return ONLY markdown.

Do not wrap the markdown in triple backticks.
`;
}
