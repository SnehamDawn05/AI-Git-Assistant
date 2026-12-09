"use client";

import { Check, Copy } from "lucide-react";
import { useEffect, useId, useState } from "react";

interface MermaidDiagramProps {
  chart: string;
}

/**
 * Renders a Mermaid diagram client-side with a dark theme and
 * falls back to raw Mermaid source if rendering fails.
 */
export function MermaidDiagram({ chart }: MermaidDiagramProps) {
  const reactId = useId();
  const [svg, setSvg] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function renderDiagram() {
      try {
        setError(false);
        const mermaid = (await import("mermaid")).default;
        mermaid.initialize({
          startOnLoad: false,
          theme: "dark",
          securityLevel: "strict",
        });

        const safeId = `mermaid-${reactId.replaceAll(":", "")}`;
        const { svg: renderedSvg } = await mermaid.render(safeId, chart);
        if (!cancelled) {
          setSvg(renderedSvg);
        }
      } catch {
        if (!cancelled) {
          setSvg(null);
          setError(true);
        }
      }
    }

    renderDiagram();
    return () => {
      cancelled = true;
    };
  }, [chart, reactId]);

  const copySource = async () => {
    await navigator.clipboard.writeText(chart);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="space-y-2">
      <div className="flex justify-end">
        <button
          type="button"
          onClick={copySource}
          className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-all ${
            copied
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
              : "border-white/10 bg-white/5 text-muted-foreground hover:border-indigo-500/30 hover:bg-indigo-500/10 hover:text-indigo-400"
          }`}
        >
          {copied ? (
            <>
              <Check className="h-3 w-3" />
              Copied Mermaid
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" />
              Copy Mermaid
            </>
          )}
        </button>
      </div>

      {svg ? (
        <div
          className="overflow-x-auto rounded-xl border border-white/[0.08] bg-[oklch(0.08_0.02_264)] p-4 [&_svg]:mx-auto [&_svg]:max-w-full"
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      ) : (
        <div className="rounded-xl border border-white/[0.08] bg-[oklch(0.08_0.02_264)] p-4">
          {error && (
            <p className="mb-2 text-xs text-amber-400">
              Could not render diagram visually; showing Mermaid source:
            </p>
          )}
          <pre className="overflow-x-auto whitespace-pre-wrap text-xs leading-6 text-muted-foreground">
            {chart}
          </pre>
        </div>
      )}
    </div>
  );
}
