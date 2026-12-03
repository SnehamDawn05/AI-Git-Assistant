import { Bot } from "lucide-react";
import Link from "next/link";
import { ReactNode } from "react";

interface AuthCardProps {
  title: string;
  description?: string;
  children: ReactNode;
}

export function AuthCard({ title, description, children }: AuthCardProps) {
  return (
    <div className="mx-auto w-full max-w-md">
      {/* Brand header */}
      <div className="mb-7 flex flex-col items-center gap-3 text-center">
        <Link href="/" className="flex items-center gap-2.5">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-secondary">
            <Bot className="h-5 w-5 text-foreground" />
          </div>
        </Link>
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">
            {title}
          </h1>
          {description && (
            <p className="mt-1 text-sm text-muted-foreground">{description}</p>
          )}
        </div>
      </div>

      {/* Card */}
      <div className="rounded-xl border border-border bg-card p-7">
        {children}
      </div>

      {/* Footer */}
      <p className="mt-6 text-center text-xs text-muted-foreground">
        By continuing, you agree to our{" "}
        <span className="text-foreground underline underline-offset-4">
          Terms of Service
        </span>{" "}
        and{" "}
        <span className="text-foreground underline underline-offset-4">
          Privacy Policy
        </span>
        .
      </p>
    </div>
  );
}
