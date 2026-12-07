// Same-origin proxy for YouTube images so WebGL can use them as textures (CORS-safe).
const ALLOWED = ["i.ytimg.com", "yt3.ggpht.com", "yt3.googleusercontent.com"];

export async function GET(req: Request) {
  const src = new URL(req.url).searchParams.get("u");
  if (!src) return new Response("missing", { status: 400 });
  let target: URL;
  try {
    target = new URL(src);
  } catch {
    return new Response("bad url", { status: 400 });
  }
  if (target.protocol !== "https:" || !ALLOWED.includes(target.hostname)) return new Response("forbidden", { status: 403 });
  const res = await fetch(target, { next: { revalidate: 86400 } });
  if (!res.ok) return new Response("upstream", { status: 502 });
  return new Response(res.body, {
    headers: {
      "content-type": res.headers.get("content-type") || "image/jpeg",
      "cache-control": "public, max-age=86400, immutable",
      "access-control-allow-origin": "*",
    },
  });
}
