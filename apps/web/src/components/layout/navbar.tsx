"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Bot, LogOut } from "lucide-react";

import { authClient } from "@/lib/auth-client";
import { useSession } from "@/hooks/use-session";

export function Navbar() {
  const router = useRouter();
  const pathname = usePathname();

  const { user } = useSession();

  async function handleLogout() {
    await authClient.signOut();
    router.push("/login");
    router.refresh();
  }

  const navItems = [
    { label: "Dashboard", href: "/dashboard" },
    { label: "History", href: "/analysis" },
  ];

  const initials = user?.name
    ? user.name
        .split(" ")
        .map((n) => n[0])
        .join("")
        .toUpperCase()
        .slice(0, 2)
    : "U";

  return (
    <header className="sticky top-0 z-50 border-b border-border bg-background/90 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-6">
        {/* Logo */}
        <Link
          href="/dashboard"
          className="flex items-center gap-2.5 text-sm font-semibold tracking-tight text-foreground"
        >
          <div className="flex h-7 w-7 items-center justify-center rounded-md border border-border bg-secondary">
            <Bot className="h-4 w-4 text-foreground" />
          </div>
          <span>AI Git Assistant</span>
        </Link>

        {/* Navigation */}
        <nav className="flex items-center gap-1">
          {navItems.map((item) => {
            const isActive =
              pathname === item.href || pathname.startsWith(item.href + "/");
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                  isActive
                    ? "bg-secondary text-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        {/* User section */}
        <div className="flex items-center gap-3">
          {/* Avatar + name */}
          <div className="hidden items-center gap-2.5 md:flex">
            <div className="flex h-7 w-7 items-center justify-center rounded-full border border-border bg-secondary text-[11px] font-semibold text-foreground">
              {initials}
            </div>
            <div className="text-right">
              <p className="text-xs font-medium leading-tight text-foreground">
                {user?.name}
              </p>
              <p className="text-[11px] leading-tight text-muted-foreground">
                {user?.email}
              </p>
            </div>
          </div>

          {/* Divider */}
          <div className="hidden h-5 w-px bg-border md:block" />

          {/* Logout */}
          <button
            onClick={handleLogout}
            className="flex items-center gap-1.5 rounded-md border border-border bg-transparent px-2.5 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Sign out</span>
          </button>
        </div>
      </div>
    </header>
  );
}
