import { requirePerm, can } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { DashHeader, Panel, EmptyNote, StatusChip } from "@/components/dash/ui";
import { ActionForm, Field } from "@/components/dash/form";
import { gameAction, saveGames } from "@/app/actions/ytbot";
import { CHANCE_COMMANDS, FUN_COMMANDS, ROUND_GAMES, botStatus, getYtConfig } from "@/lib/ytbot";
import { ANY_YTBOT, Check, NumberField, ReadOnly, YtTabs, fmtIst } from "../_ui";

export const dynamic = "force-dynamic";

type G = { bot_id: string; game: string; prompt: string | null; answer: string | null; reward: number; status: string; winner_name: string | null; started_by: string | null; started_at: Date };

export default async function YtBotGames() {
  const { user } = await requirePerm(ANY_YTBOT, "/dashboard/admin/ytbot/games");
  const [config, rounds, { status }, winners] = await Promise.all([
    getYtConfig(),
    sql<G[]>`select bot_id, game, prompt, answer, reward, status, winner_name, started_by, started_at from ytbot_games order by bot_id desc limit 30`,
    botStatus(),
    sql<{ winner_name: string; n: number }[]>`select winner_name, count(*)::int as n from ytbot_games where status = 'won' and winner_name is not null group by winner_name order by n desc limit 10`,
  ]);
  const manage = can(user, "ytbot.manage");
  const run = manage || can(user, "ytbot.moderate");
  const g = config.games;
  const off = new Set(g.disabled);
  const active = status?.games?.active;

  return (
    <div className="space-y-6">
      <DashHeader eyebrow="YouTube live chat" title="Games" desc="Skill rounds (first correct answer wins coins), instant fun commands, and optional chance games. Bujjiii Coins have no monetary value." />
      <YtTabs active="games" />
      <ReadOnly show={!manage} />

      {run ? (
        <Panel title="Run a round" desc="Posts the question in live chat. Chat moderators can also use !startgame / !endgame.">
          {active ? <p className="mb-3 rounded-xl border border-ember/40 bg-ember/10 px-3 py-2 text-sm">Running now: {active.prompt} · ends {fmtIst(active.endsAt)}</p> : null}
          <ActionForm action={gameAction}>
            <div className="flex flex-wrap items-end gap-3">
              <Field label="Game" className="min-w-56">
                <select name="game" className="select" defaultValue="random">
                  <option value="random">Random</option>
                  {ROUND_GAMES.filter((x) => !off.has(x.key)).map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
                </select>
              </Field>
              <button name="op" value="start" className="btn btn-fire">Start round</button>
              <button name="op" value="stop" className="btn btn-ghost">Stop current</button>
            </div>
          </ActionForm>
        </Panel>
      ) : null}

      <Panel title="Game settings">
        <ActionForm action={saveGames} submit={manage ? "Save games" : undefined}>
          <fieldset disabled={!manage} className="grid gap-5">
            <div className="grid gap-3 sm:grid-cols-2">
              <Check name="enabled" label="Games on" defaultChecked={g.enabled} />
              <Check name="funCommands" label="Fun commands on (!8ball, !rps, !dice…)" defaultChecked={g.funCommands} />
            </div>
            <div className="grid gap-4 sm:grid-cols-4">
              <NumberField name="roundSeconds" label="Round time (s)" value={g.roundSeconds} min={10} max={600} />
              <NumberField name="reward" label={`Winner reward (${config.coins.short})`} value={g.reward} min={0} max={10000} />
              <NumberField name="autoStartMinutes" label="Auto-start every (min)" value={g.autoStartMinutes} min={0} max={240} hint="0 = only manual" />
              <NumberField name="userCooldownSeconds" label="Fun cmd cooldown (s)" value={g.userCooldownSeconds} min={0} max={3600} />
            </div>
            <div>
              <div className="label mb-2">Skill rounds ({ROUND_GAMES.length})</div>
              <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-4">
                {ROUND_GAMES.map((x) => <Check key={x.key} name={`game_${x.key}`} label={x.label} defaultChecked={!off.has(x.key)} />)}
              </div>
            </div>
            <div>
              <div className="label mb-2">Fun commands ({FUN_COMMANDS.length}) — no coins involved</div>
              <div className="grid gap-2 sm:grid-cols-4 lg:grid-cols-6">
                {FUN_COMMANDS.map((k) => <Check key={k} name={`game_${k}`} label={`!${k}`} defaultChecked={!off.has(k)} />)}
              </div>
            </div>
            <div>
              <div className="label mb-2">Chance games — {config.coins.chanceGamesEnabled ? <span className="text-warn">ON (Currency tab)</span> : <span className="text-muted">OFF (enable on the Currency tab)</span>}</div>
              <div className="grid gap-2 sm:grid-cols-4">
                {CHANCE_COMMANDS.map((k) => <Check key={k} name={`game_${k}`} label={`!${k}`} defaultChecked={!off.has(k)} />)}
              </div>
            </div>
          </fieldset>
        </ActionForm>
      </Panel>

      <div className="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
        <Panel title="Recent rounds">
          {rounds.length ? (
            <ul className="space-y-2 text-sm">
              {rounds.map((r) => (
                <li key={r.bot_id} className="flex items-start gap-2">
                  <StatusChip status={r.status === "won" ? "winner" : r.status} />
                  <div className="min-w-0 flex-1">
                    <div className="break-words">{r.prompt}</div>
                    <div className="text-xs text-dim">answer: {r.answer} · {r.winner_name ? `won by ${r.winner_name} (+${r.reward})` : "no winner"} · {fmtIst(r.started_at)}</div>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyNote>No rounds played yet.</EmptyNote>
          )}
        </Panel>
        <Panel title="Top winners">
          {winners.length ? (
            <ol className="space-y-1 text-sm">{winners.map((w, i) => <li key={w.winner_name} className="flex justify-between"><span>{i + 1}. {w.winner_name}</span><span className="font-mono text-muted">{w.n}</span></li>)}</ol>
          ) : (
            <EmptyNote>No winners yet.</EmptyNote>
          )}
        </Panel>
      </div>
    </div>
  );
}
