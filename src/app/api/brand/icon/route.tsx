import { ImageResponse } from "next/og";
import { getKv } from "@/lib/settings";
import type { Channel } from "@/lib/youtube";

// App icon generated from the ORIGINAL YouTube channel logo.
export async function GET(req: Request) {
  const u = new URL(req.url);
  const size = Math.min(1024, Math.max(48, Number(u.searchParams.get("size")) || 192));
  const maskable = u.searchParams.get("maskable") === "1";
  const mono = u.searchParams.get("mono") === "1";
  const ch = await getKv<Channel>("yt:channel").catch(() => null);
  const pad = maskable ? Math.round(size * 0.14) : 0;
  return new ImageResponse(
    (
      <div
        style={{
          width: size,
          height: size,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: mono ? "transparent" : "#07060b",
          borderRadius: maskable || mono ? 0 : size * 0.22,
        }}
      >
        {ch?.avatar && !mono ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={ch.avatar} width={size - pad * 2} height={size - pad * 2} style={{ borderRadius: 9999 }} alt="" />
        ) : (
          <div style={{ fontSize: size * 0.42, fontWeight: 800, color: mono ? "#fff" : "#ff6a1a", display: "flex" }}>PG</div>
        )}
      </div>
    ),
    { width: size, height: size, headers: { "cache-control": "public, max-age=86400" } },
  );
}
