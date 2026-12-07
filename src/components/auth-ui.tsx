"use client";
import { useEffect, useRef, useState } from "react";
import { Eye, EyeOff } from "lucide-react";

export function PasswordInput({ name = "password", autoComplete = "current-password", placeholder, minLength }: { name?: string; autoComplete?: string; placeholder?: string; minLength?: number }) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <input name={name} type={show ? "text" : "password"} required autoComplete={autoComplete} placeholder={placeholder} minLength={minLength} className="input pr-12" />
      <button type="button" onClick={() => setShow((s) => !s)} className="absolute right-1 top-1/2 grid size-10 -translate-y-1/2 place-items-center text-muted" aria-label={show ? "Hide password" : "Show password"}>
        {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </button>
    </div>
  );
}

/** Six separate boxes that behave like one input (paste, backspace, autofill from SMS/email). */
export function OtpInput({ name = "code", autoFocus = true }: { name?: string; autoFocus?: boolean }) {
  const [vals, setVals] = useState<string[]>(Array(6).fill(""));
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  useEffect(() => {
    if (autoFocus) refs.current[0]?.focus();
  }, [autoFocus]);
  const set = (i: number, v: string) => {
    const digits = v.replace(/\D/g, "");
    if (digits.length > 1) {
      const next = [...vals];
      for (let k = 0; k < 6 - i && k < digits.length; k++) next[i + k] = digits[k];
      setVals(next);
      refs.current[Math.min(5, i + digits.length)]?.focus();
      return;
    }
    const next = [...vals];
    next[i] = digits;
    setVals(next);
    if (digits && i < 5) refs.current[i + 1]?.focus();
  };
  return (
    <div className="flex justify-between gap-2">
      <input type="hidden" name={name} value={vals.join("")} />
      {vals.map((v, i) => (
        <input
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          value={v}
          inputMode="numeric"
          autoComplete={i === 0 ? "one-time-code" : "off"}
          maxLength={6}
          aria-label={`Digit ${i + 1}`}
          onChange={(e) => set(i, e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Backspace" && !vals[i] && i > 0) refs.current[i - 1]?.focus();
          }}
          className="input h-14 w-full min-w-0 text-center font-display text-2xl font-bold"
        />
      ))}
    </div>
  );
}

export function useCooldown(initial = 0) {
  const [left, setLeft] = useState(initial);
  useEffect(() => {
    if (left <= 0) return;
    const t = setTimeout(() => setLeft((l) => l - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);
  return [left, setLeft] as const;
}

export function FormError({ msg }: { msg?: string | null }) {
  if (!msg) return null;
  return <p className="rounded-xl border border-bad/40 bg-bad/10 px-3 py-2 text-sm text-bad" role="alert">{msg}</p>;
}
export function FormOk({ msg }: { msg?: string | null }) {
  if (!msg) return null;
  return <p className="rounded-xl border border-ok/40 bg-ok/10 px-3 py-2 text-sm text-ok" role="status">{msg}</p>;
}
