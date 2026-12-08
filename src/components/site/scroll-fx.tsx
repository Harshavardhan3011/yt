"use client";
import { useEffect } from "react";
import { usePathname } from "next/navigation";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";

gsap.registerPlugin(ScrollTrigger);

declare global {
  interface Window {
    __lenis?: Lenis;
  }
}

/**
 * Site-wide smooth scrolling + declarative scroll animations (server components opt in with data attributes):
 *   data-reveal="up|down|left|right|scale|blur"  data-delay="0.1"   — fade + gentle move
 *   data-stagger                                  — children rise one by one
 *   data-split                                    — headline words rise from a mask (see <Split>)
 *   data-parallax="0.3"                           — scrubbed vertical drift
 *   data-wipe="up|left|circle"                    — clip-path reveal tied to scroll
 *   data-rise                                     — product-window style: tilted + smaller → flat + full as it scrolls in
 *   data-count="1234" data-format="compact"       — number counts up once
 *   data-hscroll + [data-hscroll-track]           — pinned horizontal scroll (desktop)
 *   data-stack + [data-stack-card]                — sticky stacking cards
 *   data-features: [data-feature-item=i] + [data-feature-media=i] — sticky feature scrollytelling
 *   data-progress                                 — page progress bar
 */
export function ScrollFX() {
  const pathname = usePathname();

  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) return;
    const lenis = new Lenis({ lerp: 0.11, wheelMultiplier: 1, smoothWheel: true, syncTouch: false });
    window.__lenis = lenis;
    lenis.on("scroll", ScrollTrigger.update);
    const raf = (t: number) => lenis.raf(t * 1000);
    gsap.ticker.add(raf);
    gsap.ticker.lagSmoothing(0);
    return () => {
      gsap.ticker.remove(raf);
      lenis.destroy();
      window.__lenis = undefined;
    };
  }, []);

  useEffect(() => {
    window.__lenis?.scrollTo(0, { immediate: true });
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const isMobile = window.innerWidth < 768;
    const cleanups: (() => void)[] = [];

    const ctx = gsap.context(() => {
      // feature scrollytelling works (without motion) even for reduced-motion users
      gsap.utils.toArray<HTMLElement>("[data-features]").forEach((wrap) => {
        const items = gsap.utils.toArray<HTMLElement>(wrap.querySelectorAll("[data-feature-item]"));
        const media = gsap.utils.toArray<HTMLElement>(wrap.querySelectorAll("[data-feature-media]"));
        const set = (i: string) => {
          items.forEach((el) => el.classList.toggle("is-on", el.dataset.featureItem === i));
          media.forEach((el) => el.classList.toggle("is-on", el.dataset.featureMedia === i));
        };
        if (items[0]) set(items[0].dataset.featureItem!);
        items.forEach((el) =>
          ScrollTrigger.create({ trigger: el, start: "top 60%", end: "bottom 40%", onToggle: (s) => s.isActive && set(el.dataset.featureItem!) }),
        );
      });

      if (reduce) {
        gsap.set("[data-reveal], [data-stagger] > *, [data-split] .w", { opacity: 1, clearProps: "transform" });
        document.querySelectorAll<HTMLElement>("[data-count]").forEach((el) => setText(el, format(Number(el.dataset.count), el.dataset.format)));
        return;
      }

      gsap.utils.toArray<HTMLElement>("[data-reveal]").forEach((el) => {
        const kind = el.dataset.reveal || "up";
        const from: gsap.TweenVars = { opacity: 0 };
        if (kind === "up") from.y = 28;
        if (kind === "down") from.y = -20;
        if (kind === "left") from.x = -32;
        if (kind === "right") from.x = 32;
        if (kind === "scale") Object.assign(from, { scale: 0.96, y: 16 });
        if (kind === "blur") Object.assign(from, { filter: "blur(10px)", y: 16 });
        gsap.fromTo(el, from, {
          opacity: 1,
          x: 0,
          y: 0,
          scale: 1,
          filter: "blur(0px)",
          duration: 1,
          delay: Number(el.dataset.delay || 0),
          ease: "expo.out",
          clearProps: "filter",
          scrollTrigger: { trigger: el, start: "top 90%", once: true },
        });
      });

      gsap.utils.toArray<HTMLElement>("[data-stagger]").forEach((el) => {
        gsap.fromTo(
          el.children,
          { opacity: 0, y: 26 },
          { opacity: 1, y: 0, duration: 0.9, ease: "expo.out", stagger: 0.07, scrollTrigger: { trigger: el, start: "top 88%", once: true } },
        );
      });

      gsap.utils.toArray<HTMLElement>("[data-split]").forEach((el) => {
        gsap.to(el.querySelectorAll(".w"), {
          yPercent: 0,
          y: 0,
          duration: 1.1,
          ease: "expo.out",
          stagger: 0.06,
          delay: Number(el.dataset.delay || 0),
          scrollTrigger: { trigger: el, start: "top 92%", once: true },
        });
      });

      gsap.utils.toArray<HTMLElement>("[data-parallax]").forEach((el) => {
        const speed = Number(el.dataset.parallax || 0.2);
        gsap.to(el, { yPercent: -100 * speed, ease: "none", scrollTrigger: { trigger: el.parentElement || el, start: "top bottom", end: "bottom top", scrub: true } });
      });

      gsap.utils.toArray<HTMLElement>("[data-wipe]").forEach((el) => {
        const dir = el.dataset.wipe || "up";
        const from = dir === "circle" ? "circle(12% at 50% 50%)" : dir === "left" ? "inset(0% 100% 0% 0% round 28px)" : "inset(12% 6% 0% 6% round 28px)";
        const to = dir === "circle" ? "circle(80% at 50% 50%)" : "inset(0% 0% 0% 0% round 28px)";
        gsap.fromTo(el, { clipPath: from }, { clipPath: to, ease: "none", scrollTrigger: { trigger: el, start: "top 95%", end: "top 45%", scrub: 0.6 } });
      });

      gsap.utils.toArray<HTMLElement>("[data-rise]").forEach((el) => {
        gsap.fromTo(
          el,
          { rotateX: isMobile ? 8 : 16, scale: isMobile ? 0.96 : 0.9, y: 40, transformPerspective: 1400, transformOrigin: "50% 0%" },
          { rotateX: 0, scale: 1, y: 0, ease: "none", scrollTrigger: { trigger: el, start: "top 100%", end: "top 30%", scrub: 0.8 } },
        );
      });

      gsap.utils.toArray<HTMLElement>("[data-count]").forEach((el) => {
        const target = Number(el.dataset.count);
        if (!Number.isFinite(target)) return;
        const obj = { v: 0 };
        gsap.to(obj, {
          v: target,
          duration: 1.8,
          ease: "power3.out",
          scrollTrigger: { trigger: el, start: "top 92%", once: true },
          onUpdate: () => setText(el, format(obj.v, el.dataset.format)),
          onComplete: () => setText(el, format(target, el.dataset.format)),
        });
      });

      gsap.utils.toArray<HTMLElement>("[data-hscroll]").forEach((section) => {
        const track = section.querySelector<HTMLElement>("[data-hscroll-track]");
        if (!track || isMobile) return; // mobile: native swipe
        const distance = () => Math.max(0, track.scrollWidth - window.innerWidth + 48);
        gsap.to(track, {
          x: () => -distance(),
          ease: "none",
          scrollTrigger: { trigger: section, start: "top top", end: () => `+=${distance()}`, pin: true, scrub: 0.8, invalidateOnRefresh: true, anticipatePin: 1 },
        });
      });

      gsap.utils.toArray<HTMLElement>("[data-stack]").forEach((wrap) => {
        const cards = gsap.utils.toArray<HTMLElement>(wrap.querySelectorAll("[data-stack-card]"));
        cards.forEach((card, i) => {
          if (i === cards.length - 1) return;
          gsap.to(card, {
            scale: 0.94 - (cards.length - i) * 0.008,
            opacity: 0.5,
            transformOrigin: "50% 0%",
            ease: "none",
            scrollTrigger: { trigger: cards[i + 1], start: "top bottom", end: "top 20%", scrub: true },
          });
        });
      });

      const bar = document.querySelector<HTMLElement>("[data-progress]");
      if (bar) gsap.to(bar, { scaleX: 1, ease: "none", scrollTrigger: { start: 0, end: "max", scrub: 0.2 } });
    });

    const refresh = () => ScrollTrigger.refresh();
    const t = window.setTimeout(refresh, 400);
    window.addEventListener("load", refresh);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("load", refresh);
      cleanups.forEach((c) => c());
      ctx.revert();
    };
  }, [pathname]);

  return null;
}

/**
 * Change the counter's existing text node instead of replacing it: React keeps a reference to that
 * node, and swapping it (textContent = …) makes React's next update or unmount throw
 * "Failed to execute 'removeChild' on 'Node'".
 */
function setText(el: HTMLElement, s: string) {
  const t = el.firstChild;
  if (t && t.nodeType === Node.TEXT_NODE && !t.nextSibling) {
    if (t.nodeValue !== s) t.nodeValue = s;
  } else if (!el.firstChild) {
    el.append(s);
  }
}

function format(v: number, fmt?: string) {
  if (fmt === "compact") return new Intl.NumberFormat("en-IN", { notation: "compact", maximumFractionDigits: 1 }).format(v);
  if (fmt === "decimal") return v.toFixed(2);
  return new Intl.NumberFormat("en-IN").format(Math.round(v));
}
