import type { Metadata, Viewport } from "next";
import { Inter, Inter_Tight, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import { getKv } from "@/lib/settings";
import type { Channel } from "@/lib/youtube";
import { PwaRegister } from "@/components/pwa-register";

const tight = Inter_Tight({ subsets: ["latin"], weight: ["500", "600", "700", "800"], variable: "--font-tight", display: "swap" });
const inter = Inter({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-inter", display: "swap" });

// Runs before paint: apply saved theme (dark default) and mark JS for reveal styles.
const BOOT = `(function(){var d=document.documentElement;d.classList.add('js');try{var q=new URLSearchParams(location.search).get('theme');if(q==='light'||q==='dark')localStorage.setItem('pg-theme',q);var t=localStorage.getItem('pg-theme');if(t==='light'||t==='dark')d.setAttribute('data-theme',t);}catch(e){}})();`;
const jet = JetBrains_Mono({ subsets: ["latin"], weight: ["400", "600"], variable: "--font-jet", display: "swap" });

export async function generateMetadata(): Promise<Metadata> {
  const ch = await getKv<Channel>("yt:channel").catch(() => null);
  const desc =
    ch?.description?.slice(0, 160) ||
    "Official home of PAVANI GAMING — Free Fire live streams, videos, Shorts, guild, squads and fan community.";
  return {
    metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000"),
    title: { default: "PAVANI GAMING FF — Official Website", template: "%s · PAVANI GAMING" },
    description: desc,
    applicationName: "PAVANI GAMING",
    manifest: "/manifest.webmanifest",
    icons: { icon: "/api/brand/icon?size=192", apple: "/api/brand/icon?size=180" },
    openGraph: {
      title: "PAVANI GAMING FF",
      description: desc,
      images: ch?.banner ? [{ url: ch.banner }] : ch?.avatar ? [{ url: ch.avatar }] : [],
      type: "website",
    },
    appleWebApp: { capable: true, title: "PAVANI GAMING", statusBarStyle: "black-translucent" },
  };
}

export const viewport: Viewport = {
  themeColor: "#07060b", // the theme toggle rewrites this meta for light mode
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="dark" className={`${tight.variable} ${inter.variable} ${jet.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: BOOT }} />
      </head>
      <body className="min-h-dvh bg-void text-text antialiased">
        {children}
        <PwaRegister />
      </body>
    </html>
  );
}
