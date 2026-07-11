'use client';

import Link from "next/link";
import { Moon, Sun, Sprout } from "lucide-react";
import { useTheme } from "@/lib/themeProvider";

export function Header() {
  const { isDarkMode, toggleTheme } = useTheme();

  return (
    <header className="sticky top-0 z-50 border-b border-slate-200/70 bg-white/70 backdrop-blur-xl dark:border-slate-800 dark:bg-slate-950/70">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-6">

        <Link
          href="/"
          className="flex items-center gap-3"
        >
          <div className="rounded-xl bg-gradient-to-r from-indigo-500 to-violet-500 p-2 text-white">
            <Sprout className="h-5 w-5" />
          </div>

          <span className="text-xl font-bold text-slate-900 dark:text-white">
            GrowEasy
          </span>
        </Link>

        <div className="flex items-center gap-4">

          <Link
            href="/upload"
            className="hidden rounded-lg px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 md:block"
          >
            Upload
          </Link>

          <button
            onClick={toggleTheme}
            className="rounded-xl border border-slate-200 bg-white p-2 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800"
          >
            {isDarkMode ? (
              <Sun className="h-5 w-5" />
            ) : (
              <Moon className="h-5 w-5" />
            )}
          </button>
        </div>
      </div>
    </header>
  );
}