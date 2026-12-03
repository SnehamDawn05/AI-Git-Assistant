"use client";

import { useSession } from "@/hooks/use-session";

export function DashboardHeader() {
  const { user } = useSession();

  const firstName = user?.name?.split(" ")[0] ?? "there";

  return (
    <div className="flex flex-col gap-1.5 pb-2">
      <h1 className="text-2xl font-semibold tracking-tight text-foreground md:text-3xl">
        <span className="text-muted-foreground">Hey, </span>
        <span>{firstName}</span>
      </h1>

      <p className="text-sm text-muted-foreground">
        Paste a GitHub repository or pull request URL below to start an
        analysis.
      </p>
    </div>
  );
}
