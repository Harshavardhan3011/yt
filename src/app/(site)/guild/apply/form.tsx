"use client";
import { useActionState, useState } from "react";
import Link from "next/link";
import { Crosshair, Crown, Shield, Swords, Target, Users, Zap, Trophy } from "lucide-react";
import { submitApplication } from "@/app/actions/public";
import { cn } from "@/lib/utils";

const ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  Rusher: Zap,
  Sniper: Crosshair,
  Support: Shield,
  IGL: Crown,
  Assaulter: Swords,
  "All Rounder": Target,
  "Casual Player": Users,
  "Competitive Player": Trophy,
};
const DESC: Record<string, string> = {
  Rusher: "Aggressive gameplay",
  Sniper: "Long-range combat",
  Support: "Team support",
  IGL: "In-game leader",
  Assaulter: "Offensive gameplay",
  "All Rounder": "Multiple roles",
  "Casual Player": "Regular guild gameplay",
  "Competitive Player": "Tournament gameplay",
};

export function ApplyForm(p: { roles: string[]; styles: string[]; ranks: string[]; screenshot: string; requirements: string[]; defaultEmail: string; defaultName: string }) {
  const [state, action, pending] = useActionState(submitApplication, null);
  const [roles, setRoles] = useState<string[]>([]);

  if (state?.ok)
    return (
      <div className="hud border border-ok/40 bg-panel p-8 text-center sm:p-12">
        <div className="font-display text-3xl font-bold">Application submitted ✓</div>
        <p className="mx-auto mt-3 max-w-md text-muted">Leaders will review it soon. Save your status link — or find it in your dashboard if you&apos;re logged in.</p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          {state.statusUrl ? <Link href={state.statusUrl} className="btn btn-fire">Check status</Link> : null}
          <Link href="/dashboard" className="btn btn-ghost">Dashboard</Link>
        </div>
      </div>
    );

  return (
    <form action={action} className="grid gap-8">
      <fieldset className="hud grid gap-4 border border-line bg-panel p-6 sm:grid-cols-2 sm:p-8">
        <legend className="sr-only">Player details</legend>
        <div className="font-display text-xl font-bold sm:col-span-2">Player details</div>
        <label className="field">
          <span className="label">Player name *</span>
          <input name="player_name" required maxLength={80} defaultValue={p.defaultName} className="input" />
        </label>
        <label className="field">
          <span className="label">In-game name *</span>
          <input name="ign" required maxLength={40} className="input" />
        </label>
        <label className="field">
          <span className="label">Free Fire UID *</span>
          <input name="ff_uid" required inputMode="numeric" pattern="\d{6,13}" placeholder="1234567890" className="input font-mono" />
        </label>
        <label className="field">
          <span className="label">Player level *</span>
          <input name="ff_level" required type="number" min={1} max={100} className="input" />
        </label>
        <label className="field">
          <span className="label">Current rank *</span>
          <select name="current_rank" required className="select" defaultValue="">
            <option value="" disabled>Select rank</option>
            {p.ranks.map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="label">Highest rank</span>
          <select name="highest_rank" className="select" defaultValue="">
            <option value="">—</option>
            {p.ranks.map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
        </label>
      </fieldset>

      <fieldset className="hud border border-line bg-panel p-6 sm:p-8">
        <legend className="sr-only">Roles</legend>
        <div className="font-display text-xl font-bold">Preferred roles *</div>
        <p className="mt-1 text-sm text-muted">Pick every role that suits you.</p>
        <div className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-4">
          {p.roles.map((r) => {
            const Icon = ICONS[r] ?? Target;
            const on = roles.includes(r);
            return (
              <label
                key={r}
                className={cn(
                  "relative flex min-h-28 cursor-pointer flex-col gap-2 rounded-2xl border p-4 transition",
                  on ? "border-ember bg-ember/10 " : "border-line-2 hover:border-ember/50",
                )}
              >
                <input type="checkbox" name="game_roles" value={r} className="sr-only" checked={on} onChange={() => setRoles((x) => (on ? x.filter((y) => y !== r) : [...x, r]))} />
                <Icon className={cn("size-6", on ? "text-ember" : "text-muted")} />
                <span className="font-display font-bold">{r}</span>
                <span className="text-xs text-muted">{DESC[r] ?? ""}</span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <fieldset className="hud grid gap-4 border border-line bg-panel p-6 sm:grid-cols-2 sm:p-8">
        <legend className="sr-only">About you</legend>
        <div className="font-display text-xl font-bold sm:col-span-2">About your game</div>
        <label className="field">
          <span className="label">Playing style *</span>
          <select name="play_style" required className="select" defaultValue="">
            <option value="" disabled>Select style</option>
            {p.styles.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="label">Discord username</span>
          <input name="discord_username" maxLength={60} className="input" />
        </label>
        <label className="field sm:col-span-2">
          <span className="label">Gaming experience</span>
          <textarea name="experience" maxLength={1000} className="textarea" placeholder="Tournaments played, guilds, achievements…" />
        </label>
        <label className="field sm:col-span-2">
          <span className="label">Why do you want to join? *</span>
          <textarea name="reason" required maxLength={2000} className="textarea" />
        </label>
        {p.screenshot !== "off" ? (
          <label className="field">
            <span className="label">Profile screenshot {p.screenshot === "required" ? "*" : "(optional)"}</span>
            <input name="screenshot" type="file" accept="image/*" required={p.screenshot === "required"} className="input file:mr-3 file:rounded-lg file:border-0 file:bg-ember file:px-3 file:py-1 file:text-void" />
          </label>
        ) : null}
        <label className="field">
          <span className="label">Contact email (for status updates)</span>
          <input name="contact_email" type="email" defaultValue={p.defaultEmail} className="input" />
        </label>
      </fieldset>

      {p.requirements.length ? (
        <div className="card p-5 text-sm">
          <div className="mb-2 font-semibold">Guild requirements</div>
          <ul className="space-y-1 text-muted">
            {p.requirements.map((r) => (
              <li key={r}>◆ {r}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <label className="flex items-start gap-3 text-sm">
        <input type="checkbox" name="rules_accepted" required className="check mt-0.5" />
        <span>
          I have read and accept the <Link href="/guild#rules" className="text-ember-2 underline">guild rules</Link> and the <Link href="/terms" className="text-ember-2 underline">terms</Link>. *
        </span>
      </label>
      {state?.error ? <p className="rounded-xl border border-bad/40 bg-bad/10 p-3 text-sm text-bad">{state.error}</p> : null}
      <button className="btn btn-fire w-full sm:w-auto" disabled={pending}>
        {pending ? "Submitting…" : "Submit application"}
      </button>
    </form>
  );
}
