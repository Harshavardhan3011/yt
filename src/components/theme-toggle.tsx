"use client";
import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";
import { cn } from "@/lib/utils";

export type Theme = "dark" | "light";
const META = { dark: "#07060b", light: "#f7f5f2" } as const;

export function currentTheme(): Theme {
  if (typeof document === "undefined") return "dark";
  return document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark";
}

export function applyTheme(t: Theme) {
  const d = document.documentElement;
  d.classList.add("theme-anim");
  d.setAttribute("data-theme", t);
  try {
    localStorage.setItem("pg-theme", t);
  } catch {}
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute("content", META[t]));
  window.dispatchEvent(new CustomEvent("pg-theme", { detail: t }));
  window.setTimeout(() => d.classList.remove("theme-anim"), 450);
}

/** Hook for components (e.g. the hero shader) that react to theme changes. */
export function useTheme(): Theme {
  const [t, setT] = useState<Theme>("dark");
  useEffect(() => {
    setT(currentTheme());
    const on = (e: Event) => setT((e as CustomEvent<Theme>).detail);
    window.addEventListener("pg-theme", on);
    return () => window.removeEventListener("pg-theme", on);
  }, []);
  return t;
}

export function ThemeToggle({ className }: { className?: string }) {
  const t = useTheme();
  useEffect(() => {
    document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute("content", META[currentTheme()]));
  }, []);
  const next: Theme = t === "dark" ? "light" : "dark";
  return (
    <button
      type="button"
      onClick={() => applyTheme(next)}
      className={cn("grid size-10 place-items-center rounded-full text-muted transition hover:bg-panel-2 hover:text-text", className)}
      aria-label={`Switch to ${next} theme`}
      title={`Switch to ${next} theme`}
    >
      {t === "dark" ? <Sun className="size-[18px]" /> : <Moon className="size-[18px]" />}
    </button>
  );
}
