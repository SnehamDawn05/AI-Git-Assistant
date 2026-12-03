import { Bot } from "lucide-react";
import { AnalysisForm } from "./analysis-form";

export function NewAnalysisCard() {
  return (
    <div className="rounded-xl border border-border bg-card p-6 md:p-7">
      <div className="mb-6 flex items-center gap-3">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-secondary">
          <Bot className="h-4 w-4 text-foreground" />
        </div>
        <div>
          <h2 className="text-base font-semibold text-foreground">
            New Analysis
          </h2>
          <p className="text-xs text-muted-foreground">
            Choose a type and paste a GitHub URL
          </p>
        </div>
      </div>

      <AnalysisForm />
    </div>
  );
}
