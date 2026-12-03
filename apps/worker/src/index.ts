import "./env.js";

import {
  OpenRouterError,
  generateReadme,
  generateSummary,
  isDailyQuotaError,
  reviewPullRequest,
} from "@repo/ai";

import {
  AnalysisStatus,
  saveAnalysisResult,
  updateAnalysisStatus,
} from "@repo/db";

import { Worker } from "bullmq";

import {
  cleanupRepository,
  cloneRepository,
  getLocalCommitSha,
  getPullRequestHeadSha,
  getRemoteHeadCommitSha,
  loadPullRequestContext,
  loadRepositoryContext,
  parsePullRequestUrl,
  type PRContext,
} from "@repo/github";

import {
  ANALYSIS_QUEUE_NAME,
  JobType,
  type AnalysisJobData,
  type CacheKeyOptions,
  getCache,
  setAnalysisProgress,
  setCache,
} from "@repo/queue/server";

type WorkerPhase =
  | "INIT"
  | "CACHE_CHECK"
  | "CLONE"
  | "CONTEXT_LOAD"
  | "PR_CONTEXT_LOAD"
  | "AI_ANALYSIS"
  | "SAVE_RESULT"
  | "COMPLETED";

function toUserFriendlyErrorMessage(
  error: unknown,
  phase: WorkerPhase,
): string {
  const message = error instanceof Error ? error.message : String(error);
  const lower = message.toLowerCase();

  if (isDailyQuotaError(error)) {
    return "The AI provider's daily free-tier request limit has been reached. Please try again after the daily reset or add credits to your OpenRouter account.";
  }

  if (
    (error instanceof OpenRouterError && error.status === 429) ||
    lower.includes("rate limit")
  ) {
    return "The AI service is currently rate-limited. Please wait a moment and try again.";
  }

  if (lower.includes("openrouter_api_key")) {
    return "The AI service API key is not configured on the server.";
  }

  if (
    phase === "CLONE" ||
    lower.includes("not found") ||
    lower.includes("repository")
  ) {
    return "Could not access or clone this repository. Please verify the URL is correct and the repository is public.";
  }

  if (phase === "PR_CONTEXT_LOAD") {
    return "Could not load the pull request details from GitHub. Please verify the PR URL and try again.";
  }

  if (error instanceof SyntaxError || lower.includes("json")) {
    return "The AI returned an unexpected response format. Please retry the analysis.";
  }

  return "Something went wrong while processing this repository. Please try again.";
}

const worker = new Worker<AnalysisJobData>(
  ANALYSIS_QUEUE_NAME,
  async (job) => {
    console.log();
    console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
    console.log("🚀 New Analysis Job");
    console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
    console.log();

    console.log(`🆔 Job ID: ${job.id}`);
    console.log(`📌 Analysis Type: ${job.data.type}`);

    if (job.data.type === JobType.REVIEW) {
      console.log(`🔀 Pull Request: ${job.data.pullRequestUrl}`);
    } else {
      console.log(`📂 Repository: ${job.data.repositoryUrl}`);
    }

    console.log();

    let repositoryPath: string | undefined;
    let prContext: PRContext | undefined;
    const cacheOptions: CacheKeyOptions = {};
    let currentPhase: WorkerPhase = "INIT";

    const reportProgress = async (
      percent: number,
      stage: string,
      phase: WorkerPhase = currentPhase,
    ) => {
      await setAnalysisProgress(job.data.analysisId, {
        percent,
        stage,
        phase,
      }).catch(() => {});
    };

    try {
      // --------------------------------------------------
      // Update Status
      // --------------------------------------------------

      await updateAnalysisStatus(
        job.data.analysisId,
        AnalysisStatus.PROCESSING,
      );
      await reportProgress(5, "Starting analysis...", "INIT");

      // --------------------------------------------------
      // Determine Repository URL & Cache Options
      // --------------------------------------------------

      let repositoryUrl = job.data.repositoryUrl;

      if (job.data.type === JobType.REVIEW && job.data.pullRequestUrl) {
        try {
          const parsed = parsePullRequestUrl(job.data.pullRequestUrl);
          repositoryUrl = `https://github.com/${parsed.owner}/${parsed.repository}`;
          console.log(`📂 Derived Repository: ${repositoryUrl}`);

          cacheOptions.pullNumber = parsed.pullNumber;

          const headSha = await getPullRequestHeadSha(parsed);
          if (headSha) {
            cacheOptions.commitSha = headSha;
            console.log(`📌 PR #${parsed.pullNumber} Head SHA: ${headSha}`);
          }
        } catch (err) {
          console.warn("⚠️ Failed to resolve PR metadata for cache:", err);
        }
      } else {
        try {
          const commitSha = await getRemoteHeadCommitSha(repositoryUrl);
          if (commitSha) {
            cacheOptions.commitSha = commitSha;
            console.log(`📌 Remote HEAD SHA: ${commitSha}`);
          }
        } catch (err) {
          console.warn("⚠️ Failed to resolve remote HEAD SHA for cache:", err);
        }
      }

      // --------------------------------------------------
      // Check Redis Cache
      // --------------------------------------------------

      currentPhase = "CACHE_CHECK";
      await reportProgress(10, "Checking cache...", "CACHE_CHECK");
      console.log();
      console.log("⚡ Checking Redis cache...");

      const cachedResult = await getCache(
        job.data.owner,
        job.data.repository,
        job.data.type,
        cacheOptions,
      );

      if (cachedResult) {
        console.log("✅ Cache hit");

        currentPhase = "SAVE_RESULT";
        await reportProgress(95, "Loading cached results...", "SAVE_RESULT");
        await saveAnalysisResult(job.data.analysisId, cachedResult);

        currentPhase = "COMPLETED";
        await updateAnalysisStatus(
          job.data.analysisId,
          AnalysisStatus.COMPLETED,
        );
        await reportProgress(100, "Analysis complete", "COMPLETED");

        console.log("💾 Cached result saved to database");

        console.log();
        console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
        console.log("✅ Analysis Complete (CACHE)");
        console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
        console.log();

        return;
      }

      console.log("❌ Cache miss");

      // --------------------------------------------------
      // Clone Repository
      // --------------------------------------------------

      currentPhase = "CLONE";
      await reportProgress(15, "Cloning repository...", "CLONE");
      console.log();
      console.log("📥 Cloning repository...");

      repositoryPath = await cloneRepository(repositoryUrl);

      // Fallback: Obtain commit SHA locally if remote lookup didn't succeed
      if (!cacheOptions.commitSha && job.data.type !== JobType.REVIEW) {
        const localSha = await getLocalCommitSha(repositoryPath);
        if (localSha) {
          cacheOptions.commitSha = localSha;
        }
      }

      // --------------------------------------------------
      // Repository Context
      // --------------------------------------------------

      currentPhase = "CONTEXT_LOAD";
      await reportProgress(25, "Scanning repository files...", "CONTEXT_LOAD");
      console.log();
      console.log("📦 Building repository context...");

      const repositoryContext = await loadRepositoryContext(repositoryPath);

      console.log();
      console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
      console.log("📦 Repository Context");
      console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
      console.log();

      console.log(`📁 Repository: ${repositoryContext.repositoryName}`);

      console.log(`📄 Files Loaded: ${repositoryContext.totalFiles}`);

      console.log(`📂 Folders: ${repositoryContext.folders.length}`);

      console.log(
        `💾 Context Size: ${(repositoryContext.totalSize / 1024).toFixed(
          2,
        )} KB`,
      );

      console.log(
        `📘 README: ${repositoryContext.readme ? "✅ Found" : "❌ Not Found"}`,
      );

      console.log(
        `📦 package.json: ${
          repositoryContext.packageJson ? "✅ Found" : "❌ Not Found"
        }`,
      );

      // --------------------------------------------------
      // Pull Request Context
      // --------------------------------------------------

      if (job.data.type === JobType.REVIEW && job.data.pullRequestUrl) {
        currentPhase = "PR_CONTEXT_LOAD";
        await reportProgress(
          30,
          "Loading pull request diff...",
          "PR_CONTEXT_LOAD",
        );
        console.log();
        console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
        console.log("🔀 Pull Request Context");
        console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
        console.log();

        prContext = await loadPullRequestContext(job.data.pullRequestUrl);

        console.log(`🔢 PR #${prContext.metadata.number}`);
        console.log(`📝 Title: ${prContext.metadata.title}`);
        console.log(`👤 Author: ${prContext.metadata.author}`);

        console.log(
          `🌿 ${prContext.metadata.headBranch} → ${prContext.metadata.baseBranch}`,
        );

        console.log(`📄 Changed Files: ${prContext.files.length}`);
        console.log(`➕ Additions: ${prContext.metadata.additions}`);
        console.log(`➖ Deletions: ${prContext.metadata.deletions}`);
        console.log(`🧩 Commits: ${prContext.metadata.commits}`);
      }

      // --------------------------------------------------
      // AI Analysis
      // --------------------------------------------------
      console.log();
      console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
      console.log("🤖 AI Analysis");
      console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
      console.log();

      currentPhase = "AI_ANALYSIS";
      const onAiProgress = async ({
        stage,
        percent,
      }: {
        stage: string;
        percent: number;
      }) => {
        await reportProgress(percent, stage, "AI_ANALYSIS");
      };

      switch (job.data.type) {
        case JobType.SUMMARY: {
          console.log("📝 Generating repository summary...");

          const summary = await generateSummary(
            repositoryContext,
            onAiProgress,
          );

          currentPhase = "SAVE_RESULT";
          await reportProgress(95, "Saving summary...", "SAVE_RESULT");
          await saveAnalysisResult(job.data.analysisId, summary);

          await setCache(
            job.data.owner,
            job.data.repository,
            job.data.type,
            summary,
            cacheOptions,
          );

          console.log();
          console.log("✅ Summary Generated");
          console.log("💾 Summary saved to database");
          console.log("⚡ Summary cached in Redis");

          break;
        }

        case JobType.README: {
          console.log("📘 Generating README...");

          const readme = await generateReadme(repositoryContext, onAiProgress);

          currentPhase = "SAVE_RESULT";
          await reportProgress(95, "Saving README...", "SAVE_RESULT");
          await saveAnalysisResult(job.data.analysisId, {
            markdown: readme.markdown,
          });

          await setCache(
            job.data.owner,
            job.data.repository,
            job.data.type,
            {
              markdown: readme.markdown,
            },
            cacheOptions,
          );

          console.log();
          console.log("✅ README Generated");
          console.log("💾 README saved to database");
          console.log("⚡ README cached in Redis");

          break;
        }

        case JobType.REVIEW: {
          if (!prContext) {
            throw new Error("Pull Request context not found.");
          }

          if (!cacheOptions.commitSha && prContext.metadata.headSha) {
            cacheOptions.commitSha = prContext.metadata.headSha;
          }

          console.log("🔍 Reviewing Pull Request...");

          const review = await reviewPullRequest(
            repositoryContext,
            prContext,
            onAiProgress,
          );

          currentPhase = "SAVE_RESULT";
          await reportProgress(
            95,
            "Saving pull request review...",
            "SAVE_RESULT",
          );
          await saveAnalysisResult(job.data.analysisId, review);

          await setCache(
            job.data.owner,
            job.data.repository,
            job.data.type,
            review,
            cacheOptions,
          );

          console.log();
          console.log("✅ Review Generated");
          console.log("💾 Review saved to database");
          console.log("⚡ Review cached in Redis");

          break;
        }

        default:
          throw new Error(`Unsupported analysis type: ${job.data.type}`);
      }

      // --------------------------------------------------
      // Mark Analysis Completed
      // --------------------------------------------------

      currentPhase = "COMPLETED";
      await updateAnalysisStatus(job.data.analysisId, AnalysisStatus.COMPLETED);
      await reportProgress(100, "Analysis complete", "COMPLETED");

      console.log();
      console.log("✅ Analysis marked as COMPLETED");

      // --------------------------------------------------
      // Cleanup
      // --------------------------------------------------

      if (repositoryPath) {
        console.log();
        console.log("🗑️ Cleaning temporary repository...");

        await cleanupRepository(repositoryPath);

        console.log("✅ Temporary repository deleted");
      }

      console.log();
      console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
      console.log("✅ Analysis Complete");
      console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
      console.log();
    } catch (error) {
      const userErrorMessage = toUserFriendlyErrorMessage(error, currentPhase);

      await setAnalysisProgress(job.data.analysisId, {
        percent: 0,
        stage: "Failed",
        phase: currentPhase,
        errorMessage: userErrorMessage,
      }).catch(() => {});

      await updateAnalysisStatus(
        job.data.analysisId,
        AnalysisStatus.FAILED,
      ).catch(() => {});

      console.error();
      console.error("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
      console.error("❌ ANALYSIS JOB FAILED (DEV DIAGNOSTICS)");
      console.error("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
      console.error(`🆔 Job ID:        ${job.id}`);
      console.error(`🔎 Analysis ID:   ${job.data.analysisId}`);
      console.error(`📌 Type:          ${job.data.type}`);
      console.error(
        `📂 Target:        ${job.data.pullRequestUrl ?? job.data.repositoryUrl}`,
      );
      console.error(`📍 Failed Phase:  ${currentPhase}`);
      console.error(
        `🏷️ Error Name:    ${error instanceof Error ? error.name : typeof error}`,
      );
      if (error instanceof OpenRouterError && error.status !== undefined) {
        console.error(`🌐 HTTP Status:   ${error.status}`);
      }
      console.error(
        `💬 Error Message: ${error instanceof Error ? error.message : String(error)}`,
      );
      if (error instanceof Error && error.stack) {
        console.error("📚 Stack Trace:");
        console.error(error.stack);
      }
      console.error("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");

      if (repositoryPath) {
        console.log();
        console.log("🗑️ Cleaning temporary repository...");

        await cleanupRepository(repositoryPath).catch(() => {});

        console.log("✅ Temporary repository deleted");
      }

      throw error;
    }
  },
  {
    connection: {
      url: process.env.REDIS_URL!,
    },
  },
);

worker.on("ready", () => {
  console.log("✅ Worker is listening...");
});

worker.on("completed", (job) => {
  console.log(`✅ Job ${job.id} completed`);
});

worker.on("failed", (job, error) => {
  console.error(`❌ Job ${job?.id} failed`);
  console.error(error);
});

console.log("🚀 Worker started");

// --------------------------------------------------
// Health Check Server (for Render / Koyeb / Cloud free web services)
// --------------------------------------------------
import express from "express";

const app = express();
const PORT = process.env.PORT || 8080;

app.get("/", (_req, res) => {
  res.status(200).json({ status: "ok", message: "Worker is running" });
});

app.get("/health", (_req, res) => {
  res.status(200).json({ status: "healthy" });
});

app.listen(PORT, () => {
  console.log(`🌐 Health check server listening on port ${PORT}`);
});
