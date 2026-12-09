const HEALTHCHECK_INTERVAL_MS = 14 * 60 * 1000;

declare global {
  var __keepAliveStarted: boolean | undefined;
}

function getKeepAliveTargets(): string[] {
  const targets: string[] = [];
  const appUrl =
    process.env.RENDER_EXTERNAL_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.BETTER_AUTH_URL;

  if (
    appUrl &&
    !appUrl.includes("localhost") &&
    !appUrl.includes("127.0.0.1")
  ) {
    targets.push(`${appUrl.replace(/\/$/, "")}/api/health`);
  }

  const workerUrl = process.env.WORKER_URL;
  if (
    workerUrl &&
    !workerUrl.includes("localhost") &&
    !workerUrl.includes("127.0.0.1")
  ) {
    targets.push(`${workerUrl.replace(/\/$/, "")}/health`);
  }

  return targets;
}

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (globalThis.__keepAliveStarted) return;
  globalThis.__keepAliveStarted = true;

  const targets = getKeepAliveTargets();
  if (targets.length === 0) return;

  const timer = setInterval(() => {
    for (const url of targets) {
      fetch(url, { signal: AbortSignal.timeout(5000) }).catch(() => {
        // Ignore transient keep-alive errors
      });
    }
  }, HEALTHCHECK_INTERVAL_MS);

  timer.unref();
}
