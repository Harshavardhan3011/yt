import { requirePerm } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { DashHeader, Panel, EmptyNote, StatusChip, Tabs } from "@/components/dash/ui";
import { ActionForm, Field } from "@/components/dash/form";
import { updateContact } from "@/app/actions/admin";
import { fmtDateTime } from "@/lib/utils";

export default async function InboxPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status = "open" } = await searchParams;
  await requirePerm("submissions.review", "/dashboard/admin/inbox");
  const filter = status === "open" ? ["new", "in_progress"] : [status];
  const [rows, counts] = await Promise.all([
    sql<{ id: string; name: string; email: string; kind: string; subject: string; message: string; status: string; response: string | null; created_at: Date }[]>`
      select id, name, email, kind, subject, message, status, response, created_at from contact_messages where status = any(${filter}) order by created_at desc limit 80`,
    sql<{ status: string; n: number }[]>`select status, count(*)::int as n from contact_messages group by status`,
  ]);
  const c = (s: string[]) => counts.filter((x) => s.includes(x.status)).reduce((a, b) => a + b.n, 0);
  return (
    <div>
      <DashHeader eyebrow="Contact form" title="Inbox" desc="Business, collab, sponsorship and support messages. Reply from your own email — the address is shown on each message." />
      <Tabs
        active={status}
        items={[
          { key: "open", label: "Open", href: "?status=open", count: c(["new", "in_progress"]) },
          { key: "responded", label: "Responded", href: "?status=responded", count: c(["responded"]) },
          { key: "closed", label: "Closed", href: "?status=closed", count: c(["closed"]) },
        ]}
      />
      {rows.length ? (
        <div className="space-y-3">
          {rows.map((m) => (
            <Panel key={m.id} title={m.subject || `(${m.kind})`} desc={`${m.name} · ${m.email} · ${fmtDateTime(m.created_at)}`} actions={<><span className="chip">{m.kind}</span> <StatusChip status={m.status} /></>}>
              <p className="whitespace-pre-wrap text-sm">{m.message}</p>
              <ActionForm action={updateContact} className="mt-4" submit="Update" submitClass="btn btn-ghost btn-sm">
                <input type="hidden" name="id" value={m.id} />
                <div className="grid gap-3 sm:grid-cols-[200px_1fr]">
                  <Field label="Status">
                    <select name="status" defaultValue={m.status === "new" ? "in_progress" : m.status} className="select">
                      <option value="new">New</option>
                      <option value="in_progress">In progress</option>
                      <option value="responded">Responded</option>
                      <option value="closed">Closed</option>
                    </select>
                  </Field>
                  <Field label="Internal note"><input name="response" defaultValue={m.response ?? ""} className="input" /></Field>
                </div>
                <a href={`mailto:${m.email}?subject=${encodeURIComponent("Re: " + (m.subject || "PAVANI GAMING"))}`} className="text-sm text-ember-2">Reply by email ↗</a>
              </ActionForm>
            </Panel>
          ))}
        </div>
      ) : (
        <EmptyNote>Inbox zero.</EmptyNote>
      )}
    </div>
  );
}
