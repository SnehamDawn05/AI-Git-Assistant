import { ReactNode } from "react";

interface SectionCardProps {
  title: string;
  icon: ReactNode;
  children: ReactNode;
  accentColor?: string;
}

export function SectionCard({ title, icon, children }: SectionCardProps) {
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card">
      {/* Header */}
      <div className="flex items-center gap-2.5 border-b border-border bg-secondary/40 px-5 py-3.5">
        <div className="flex h-7 w-7 items-center justify-center rounded-md border border-border bg-background">
          {icon}
        </div>
        <h3 className="text-sm font-medium text-foreground">{title}</h3>
      </div>

      {/* Content */}
      <div className="p-5">{children}</div>
    </div>
  );
}
