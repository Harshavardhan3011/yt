"use client";
import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { Flag, Flame, ImagePlus, MessageCircle, MoreHorizontal, Pin, Send, Trash2, Pencil, Star, Check, X } from "lucide-react";
import { addComment, createPost, deleteComment, deletePost, editPost, loadComments, moderatePost, report, toggleReaction } from "@/app/actions/community";
import type { FeedPost } from "@/lib/data";
import { cn, timeAgo } from "@/lib/utils";
import { ShareButton } from "./share-button";
import { DateTimeInput } from "@/components/date-time-input";

type Viewer = { id: string; name: string; staff: boolean; canAnnounce: boolean; guild: boolean; teams: { id: string; name: string }[] } | null;

export function Composer({ viewer, defaultKind = "post", needsApproval }: { viewer: Viewer; defaultKind?: string; needsApproval: boolean }) {
  const [state, action, pending] = useActionState(createPost, null);
  const [kind, setKind] = useState(defaultKind);
  const [vis, setVis] = useState("public");
  const [previews, setPreviews] = useState<string[]>([]);
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok) {
      formRef.current?.reset();
      setPreviews([]);
    }
  }, [state]);
  if (!viewer)
    return (
      <div className="card flex flex-wrap items-center justify-between gap-3 p-5">
        <span className="text-muted">Log in to post, react and comment.</span>
        <Link href="/login?next=/community" className="btn btn-fire btn-sm">Login</Link>
      </div>
    );
  const staffish = viewer.staff || viewer.canAnnounce;
  return (
    <form ref={formRef} action={action} className="card grid gap-3 p-4 sm:p-5">
      <div className="flex flex-wrap gap-2">
        {[
          ["post", "Post"],
          ["fanart", "Fan art"],
          ["clip", "Gaming clip"],
          ...(staffish ? [["announcement", "Announcement"], ["update", "Gaming update"]] : []),
        ].map(([k, l]) => (
          <button type="button" key={k} onClick={() => setKind(k)} className={cn("chip px-3 py-1.5", kind === k && "chip-fire")}>
            {l}
          </button>
        ))}
      </div>
      <input type="hidden" name="kind" value={kind} />
      <textarea name="body" maxLength={4000} placeholder={kind === "fanart" ? "Describe your fan art (and credit the artist)…" : "What's happening?"} className="textarea min-h-24" />
      {previews.length ? (
        <div className="flex gap-2 overflow-x-auto">
          {previews.map((p, i) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={i} src={p} alt="" className="h-20 rounded-lg object-cover" />
          ))}
        </div>
      ) : null}
      {kind === "clip" ? <input name="link_url" type="url" placeholder="Clip link (YouTube, Instagram…)" className="input" /> : null}
      <div className="flex flex-wrap items-center gap-2">
        <label className="btn btn-ghost btn-sm cursor-pointer">
          <ImagePlus className="size-4" /> {kind === "clip" ? "Media" : "Images"}
          <input
            type="file"
            name="media"
            multiple
            accept={kind === "clip" ? "image/*,video/mp4,video/webm" : "image/*"}
            className="sr-only"
            onChange={(e) => setPreviews(Array.from(e.target.files ?? []).filter((f) => f.type.startsWith("image/")).slice(0, 4).map((f) => URL.createObjectURL(f)))}
          />
        </label>
        {viewer.guild || viewer.teams.length || staffish ? (
          <select name="visibility" value={vis} onChange={(e) => setVis(e.target.value)} className="select h-9 min-h-0 w-auto py-1 text-sm">
            <option value="public">Public</option>
            {viewer.guild || staffish ? <option value="guild">Guild only</option> : null}
            {viewer.teams.length ? <option value="team">My squad</option> : null}
          </select>
        ) : null}
        {vis === "team" ? (
          <select name="team_id" className="select h-9 min-h-0 w-auto py-1 text-sm">
            {viewer.teams.map((t) => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </select>
        ) : null}
        {staffish ? <DateTimeInput name="publish_at" size="sm" placeholder="Post now" title="Schedule (optional, IST)" className="w-auto min-w-44" /> : null}
        <button className="btn btn-fire btn-sm ml-auto" disabled={pending}>
          <Send className="size-4" /> {pending ? "Posting…" : "Post"}
        </button>
      </div>
      {needsApproval && !staffish ? <p className="text-xs text-dim">Posts are reviewed by moderators before they appear.</p> : null}
      {state?.message ? <p className="text-sm text-ok">{state.message}</p> : null}
      {state?.error ? <p className="text-sm text-bad">{state.error}</p> : null}
    </form>
  );
}

type C = { id: string; parent_id: string | null; body: string; created_at: string; author_name: string | null; author_avatar: string | null; canDelete: boolean };

function Comments({ postId, signedIn }: { postId: string; signedIn: boolean }) {
  const [list, setList] = useState<C[] | null>(null);
  const [text, setText] = useState("");
  const [reply, setReply] = useState<C | null>(null);
  const [pending, start] = useTransition();
  useEffect(() => {
    loadComments(postId).then(setList);
  }, [postId]);
  const roots = (list ?? []).filter((c) => !c.parent_id);
  const kids = (id: string) => (list ?? []).filter((c) => c.parent_id === id);
  const Row = ({ c, child }: { c: C; child?: boolean }) => (
    <div className={cn("flex gap-2", child && "ml-9")}>
      <div className="size-7 shrink-0 overflow-hidden rounded-full bg-panel-2">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {c.author_avatar ? <img src={c.author_avatar} alt="" className="size-full object-cover" /> : null}
      </div>
      <div className="min-w-0 flex-1 rounded-xl bg-void/50 px-3 py-2">
        <div className="flex items-center gap-2 text-xs">
          <b>{c.author_name ?? "User"}</b>
          <span className="text-dim">{timeAgo(c.created_at)}</span>
          {!child && signedIn ? (
            <button onClick={() => setReply(c)} className="ml-auto text-dim hover:text-text">Reply</button>
          ) : null}
          {c.canDelete ? (
            <button
              onClick={() => start(async () => { await deleteComment(c.id); setList(await loadComments(postId)); })}
              className={cn("text-dim hover:text-bad", child || !signedIn ? "ml-auto" : "")}
              aria-label="Delete comment"
            >
              <Trash2 className="size-3.5" />
            </button>
          ) : null}
        </div>
        <p className="mt-0.5 whitespace-pre-line break-words text-sm">{c.body}</p>
      </div>
    </div>
  );
  return (
    <div className="mt-4 grid gap-3 border-t border-line pt-4">
      {list === null ? <div className="text-xs text-dim">Loading…</div> : null}
      {roots.map((c) => (
        <div key={c.id} className="grid gap-2">
          <Row c={c} />
          {kids(c.id).map((k) => (
            <Row key={k.id} c={k} child />
          ))}
        </div>
      ))}
      {signedIn ? (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!text.trim()) return;
            start(async () => {
              const r = await addComment(postId, text, reply?.id ?? null);
              if (r.ok) {
                setText("");
                setReply(null);
                setList(await loadComments(postId));
              }
            });
          }}
        >
          <div className="relative flex-1">
            {reply ? (
              <button type="button" onClick={() => setReply(null)} className="absolute -top-5 left-1 text-[11px] text-ember-2">
                Replying to {reply.author_name} ✕
              </button>
            ) : null}
            <input value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} placeholder="Write a comment…" className="input h-10 min-h-0" />
          </div>
          <button className="btn btn-fire btn-sm" disabled={pending}>
            <Send className="size-4" />
          </button>
        </form>
      ) : (
        <Link href="/login?next=/community" className="text-xs text-ember-2">Log in to comment</Link>
      )}
    </div>
  );
}

export function PostCard({ post, viewer }: { post: FeedPost; viewer: Viewer }) {
  const [reacted, setReacted] = useState(post.mine);
  const [count, setCount] = useState(post.reactions);
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  const [editing, setEditing] = useState(false);
  const [body, setBody] = useState(post.body);
  const [gone, setGone] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [, start] = useTransition();
  if (gone) return null;
  const mine = viewer?.id === post.author_id;
  const canMod = !!viewer?.staff;

  return (
    <article id={post.id} className={cn("card scroll-mt-28 p-4 sm:p-5", post.pinned && "border-ember/50")}>
      <header className="flex items-center gap-3">
        <div className="size-10 shrink-0 overflow-hidden rounded-full bg-panel-2 ring-1 ring-line-2">
          {post.author_avatar ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={post.author_avatar} alt="" className="size-full object-cover" />
          ) : (
            <div className="grid size-full place-items-center font-display font-bold text-ember">{(post.author_name ?? "P").slice(0, 1)}</div>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <b className="truncate">{post.author_name ?? "PAVANI GAMING"}</b>
            {post.author_staff ? <span className="chip chip-fire !py-0 text-[9px]">Staff</span> : null}
            {post.kind !== "post" ? <span className="chip !py-0 text-[9px] capitalize">{post.kind === "fanart" ? "Fan art" : post.kind}</span> : null}
            {post.visibility !== "public" ? <span className="chip chip-warn !py-0 text-[9px]">{post.visibility === "guild" ? "Guild only" : "Squad"}</span> : null}
          </div>
          <div className="text-xs text-dim">
            {timeAgo(post.created_at)}
            {post.edited_at ? " · edited" : ""}
          </div>
        </div>
        {post.pinned ? <Pin className="size-4 text-ember" /> : null}
        {viewer ? (
          <div className="relative">
            <button onClick={() => setMenu((m) => !m)} className="grid size-9 place-items-center rounded-lg text-muted hover:bg-panel-2" aria-label="Post options">
              <MoreHorizontal className="size-5" />
            </button>
            {menu ? (
              <div className="absolute right-0 top-10 z-20 grid w-44 overflow-hidden rounded-xl border border-line bg-panel-2 text-sm shadow-xl" onMouseLeave={() => setMenu(false)}>
                {mine || canMod ? (
                  <button className="flex items-center gap-2 px-3 py-2.5 text-left hover:bg-panel" onClick={() => { setEditing(true); setMenu(false); }}>
                    <Pencil className="size-4" /> Edit
                  </button>
                ) : null}
                {mine || canMod ? (
                  <button className="flex items-center gap-2 px-3 py-2.5 text-left text-bad hover:bg-panel" onClick={() => start(async () => { if (confirm("Delete this post?")) { const r = await deletePost(post.id); if (r.ok) setGone(true); } })}>
                    <Trash2 className="size-4" /> Delete
                  </button>
                ) : null}
                {canMod ? (
                  <>
                    <button className="flex items-center gap-2 px-3 py-2.5 text-left hover:bg-panel" onClick={() => start(async () => { await moderatePost(post.id, post.pinned ? "unpin" : "pin"); location.reload(); })}>
                      <Pin className="size-4" /> {post.pinned ? "Unpin" : "Pin"}
                    </button>
                    <button className="flex items-center gap-2 px-3 py-2.5 text-left hover:bg-panel" onClick={() => start(async () => { await moderatePost(post.id, "feature"); setMenu(false); })}>
                      <Star className="size-4" /> Toggle featured
                    </button>
                  </>
                ) : null}
                {!mine ? (
                  <button
                    className="flex items-center gap-2 px-3 py-2.5 text-left hover:bg-panel"
                    onClick={() => {
                      const reason = prompt("Why are you reporting this post?");
                      if (reason) start(async () => { const r = await report("post", post.id, reason); setMsg(r.message ?? r.error ?? null); });
                      setMenu(false);
                    }}
                  >
                    <Flag className="size-4" /> Report
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}
      </header>

      {editing ? (
        <div className="mt-3 grid gap-2">
          <textarea value={body} onChange={(e) => setBody(e.target.value)} className="textarea" maxLength={4000} />
          <div className="flex gap-2">
            <button className="btn btn-fire btn-sm" onClick={() => start(async () => { const r = await editPost(post.id, body); if (r.ok) setEditing(false); })}>
              <Check className="size-4" /> Save
            </button>
            <button className="btn btn-ghost btn-sm" onClick={() => { setBody(post.body); setEditing(false); }}>
              <X className="size-4" /> Cancel
            </button>
          </div>
        </div>
      ) : body ? (
        <p className="mt-3 whitespace-pre-line break-words leading-relaxed">{body}</p>
      ) : null}

      {post.media_urls.length ? (
        <div className={cn("mt-3 grid gap-2 overflow-hidden rounded-xl", post.media_urls.length > 1 && "grid-cols-2")}>
          {post.media_urls.map((m, i) =>
            /\.(mp4|webm|mov)$/i.test(m) ? (
              <video key={i} src={m} controls playsInline className="w-full rounded-xl bg-black" />
            ) : (
              <a key={i} href={m} target="_blank" rel="noopener noreferrer">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={m} alt="" loading="lazy" className="max-h-[520px] w-full rounded-xl object-cover" />
              </a>
            ),
          )}
        </div>
      ) : null}
      {post.link_url ? (
        <a href={post.link_url} target="_blank" rel="noopener noreferrer nofollow" className="mt-3 block truncate rounded-xl border border-line-2 px-3 py-2 text-sm text-ember-2">
          {post.link_url}
        </a>
      ) : null}

      <footer className="mt-4 flex items-center gap-1 text-sm">
        <button
          onClick={() => {
            if (!viewer) return (location.href = "/login?next=/community");
            setReacted((r) => !r);
            setCount((c) => c + (reacted ? -1 : 1));
            start(async () => {
              await toggleReaction(post.id);
            });
          }}
          className={cn("flex min-h-10 items-center gap-1.5 rounded-lg px-3 transition hover:bg-panel-2", reacted && "text-ember")}
          aria-pressed={reacted}
        >
          <Flame className={cn("size-[18px]", reacted && "fill-ember")} /> {count}
        </button>
        <button onClick={() => setOpen((o) => !o)} className="flex min-h-10 items-center gap-1.5 rounded-lg px-3 hover:bg-panel-2">
          <MessageCircle className="size-[18px]" /> {post.comments}
        </button>
        <ShareButton url={`/community#${post.id}`} title="PAVANI GAMING community" className="ml-auto !min-h-9 border-0" />
      </footer>
      {msg ? <p className="mt-2 text-xs text-muted">{msg}</p> : null}
      {open ? <Comments postId={post.id} signedIn={!!viewer} /> : null}
    </article>
  );
}
