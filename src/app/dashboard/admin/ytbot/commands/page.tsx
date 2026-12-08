import Link from "next/link";
import { requirePerm, can } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { DashHeader, Panel, EmptyNote, TableWrap } from "@/components/dash/ui";
import { ActionForm, Field } from "@/components/dash/form";
import { commandAction, saveCommand } from "@/app/actions/ytbot";
import { BUILTINS, getYtConfig } from "@/lib/ytbot";
import { ANY_YTBOT, NumberField, ReadOnly, YtTabs, fmtIst } from "../_ui";

export const dynamic = "force-dynamic";

type Cmd = {
  id: string; name: string; aliases: string[]; type: string; builtin: string | null; response: string; description: string; permission: string;
  user_cooldown: number; global_cooldown: number; cost: number; enabled: boolean; uses: number; last_used_at: Date | null;
};

const VARS = ["{user}", "{userName}", "{target}", "{args}", "{arg1}", "{arg2}", "{coins}", "{coinName}", "{website}", "{discord}", "{instagram}", "{youtube}", "{guildId}", "{uptime}", "{viewers}", "{streamTitle}", "{time}", "{date}", "{count}", "{random:1-100}", "{channel}", "{bot}"];

export default async function YtBotCommands({ searchParams }: { searchParams: Promise<{ edit?: string }> }) {
  const sp = await searchParams;
  const { user } = await requirePerm(ANY_YTBOT, "/dashboard/admin/ytbot/commands");
  const [config, cmds] = await Promise.all([
    getYtConfig(),
    sql<Cmd[]>`select * from ytbot_commands order by type desc, name`,
  ]);
  const manage = can(user, "ytbot.manage");
  const editing = cmds.find((c) => c.id === sp.edit);
  const p = config.prefix;

  return (
    <div className="space-y-6">
      <DashHeader eyebrow="YouTube live chat" title="Chat commands" desc={`Text commands reply with a template; built-ins run code (coins, games, polls…). Prefix: ${p}`} />
      <YtTabs active="commands" />
      <ReadOnly show={!manage} />

      {manage ? (
        <Panel title={editing ? `Edit ${p}${editing.name}` : "Add a command"} actions={editing ? <Link href="?" className="btn btn-ghost btn-sm">New command</Link> : null}>
          <ActionForm key={editing?.id ?? "new"} action={saveCommand} submit={editing ? "Save command" : "Add command"} resetOnSuccess={!editing}>
            {editing ? <input type="hidden" name="id" value={editing.id} /> : null}
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Name" hint={`Viewers type ${p}name`}><input name="name" required maxLength={32} pattern="[^\s]+" defaultValue={editing?.name} className="input" placeholder="sens" /></Field>
              <Field label="Aliases" hint="Comma-separated"><input name="aliases" defaultValue={editing?.aliases.join(", ")} className="input" placeholder="sensi, sensitivity" /></Field>
              <Field label="Description"><input name="description" maxLength={100} defaultValue={editing?.description} className="input" /></Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Type">
                <select name="type" defaultValue={editing?.type ?? "text"} className="select">
                  <option value="text">Text reply</option>
                  <option value="builtin">Built-in action</option>
                </select>
              </Field>
              <Field label="Built-in action" hint="Only for built-in type">
                <select name="builtin" defaultValue={editing?.builtin ?? ""} className="select">
                  <option value="">—</option>
                  {BUILTINS.map((b) => <option key={b} value={b}>{b}</option>)}
                </select>
              </Field>
              <Field label="Who can use it">
                <select name="permission" defaultValue={editing?.permission ?? "everyone"} className="select">
                  <option value="everyone">Everyone</option>
                  <option value="member">Channel members</option>
                  <option value="moderator">Chat moderators</option>
                  <option value="admin">Bot admins (channel IDs in Settings)</option>
                  <option value="owner">Channel owner only</option>
                </select>
              </Field>
            </div>
            <Field label="Response" hint={`Max 200 chars. For built-ins, optional wrapper using {result}. Variables: ${VARS.join(" ")}`}>
              <textarea name="response" maxLength={200} defaultValue={editing?.response} className="textarea min-h-20" placeholder="{user} PAVANI's sensitivity: 100 / 95 / 90 / 85 / 80 🎯" />
            </Field>
            <div className="grid gap-4 sm:grid-cols-3">
              <NumberField name="userCooldown" label="Per-viewer cooldown (s)" value={editing?.user_cooldown ?? 5} min={0} max={86400} />
              <NumberField name="globalCooldown" label="Global cooldown (s)" value={editing?.global_cooldown ?? 3} min={0} max={86400} />
              <NumberField name="cost" label={`Cost (${config.coins.short})`} value={editing?.cost ?? 0} min={0} max={1000000} hint="Mods use free." />
            </div>
          </ActionForm>
        </Panel>
      ) : null}

      <Panel title={`All commands (${cmds.length})`} desc="Fun & game commands (!8ball, !rps, !dice…) are managed on the Games tab.">
        {cmds.length ? (
          <TableWrap>
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted">
                <tr><th className="py-2 pr-3">Command</th><th className="pr-3">Reply</th><th className="pr-3">Access</th><th className="pr-3">Cooldown</th><th className="pr-3">Uses</th><th /></tr>
              </thead>
              <tbody className="divide-y divide-line">
                {cmds.map((c) => (
                  <tr key={c.id} className={c.enabled ? "" : "opacity-55"}>
                    <td className="py-2.5 pr-3 align-top">
                      <div className="font-mono font-semibold">{p}{c.name}</div>
                      {c.aliases.length ? <div className="font-mono text-xs text-dim">{c.aliases.map((a) => p + a).join(" ")}</div> : null}
                    </td>
                    <td className="max-w-md pr-3 align-top">
                      {c.type === "builtin" ? <span className="chip chip-fire">built-in: {c.builtin}</span> : <span className="break-words">{c.response}</span>}
                      {c.description ? <div className="text-xs text-dim">{c.description}</div> : null}
                    </td>
                    <td className="pr-3 align-top">{c.permission}{c.cost ? <div className="text-xs text-dim">{c.cost} {config.coins.short}</div> : null}</td>
                    <td className="pr-3 align-top text-xs">{c.user_cooldown}s / {c.global_cooldown}s</td>
                    <td className="pr-3 align-top">{c.uses}<div className="text-xs text-dim">{c.last_used_at ? fmtIst(c.last_used_at) : ""}</div></td>
                    <td className="align-top">
                      {manage ? (
                        <ActionForm action={commandAction}>
                          <input type="hidden" name="id" value={c.id} />
                          <div className="flex flex-wrap justify-end gap-1">
                            <Link href={`?edit=${c.id}`} className="btn btn-ghost btn-sm">Edit</Link>
                            <button name="op" value="toggle" className="btn btn-ghost btn-sm">{c.enabled ? "Disable" : "Enable"}</button>
                            <button name="op" value="delete" className="btn btn-ghost btn-sm text-bad">Delete</button>
                          </div>
                        </ActionForm>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        ) : (
          <EmptyNote>No commands. Run the database migration to get the 28 defaults.</EmptyNote>
        )}
      </Panel>
    </div>
  );
}
