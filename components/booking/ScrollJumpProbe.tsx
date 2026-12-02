"use client";

import { useEffect } from "react";

type Sample = {
  t: number;
  kind: string;
  pointerType: string;
  docTop: number;
  winY: number;
  shellTop: number | null;
  headingTop: number | null;
  targetTop: number | null;
  vvOffset: number;
  vvPage: number;
  vvHeight: number;
  innerHeight: number;
  active: string;
  scrollers: { id: string; top: number }[];
};

function shortClass(el: Element) {
  const cls = typeof el.className === "string" ? el.className : "";
  return cls.split(/\s+/).slice(0, 3).join(".");
}

function describe(el: EventTarget | Element | null) {
  if (!(el instanceof Element)) return "";
  const text = (el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 36);
  return `${el.tagName.toLowerCase()}.${shortClass(el)} ${text}`.trim();
}

function scrollers() {
  return [...document.querySelectorAll<HTMLElement>("*")].filter((el) => {
    const style = getComputedStyle(el);
    return (
      (style.overflowY === "auto" || style.overflowY === "scroll") &&
      el.clientHeight > 40 &&
      el.scrollHeight > el.clientHeight - 1
    );
  });
}

function read(
  kind: string,
  started: number,
  target: Element | null,
  pointerType = ""
): Sample {
  const viewport = window.visualViewport;
  const shell = document.querySelector(".app-shell");
  const heading = document.querySelector("h1");
  return {
    t: Math.round(performance.now() - started),
    kind,
    pointerType,
    docTop: document.scrollingElement?.scrollTop ?? 0,
    winY: window.scrollY,
    shellTop: shell ? Math.round(shell.getBoundingClientRect().top) : null,
    headingTop: heading ? Math.round(heading.getBoundingClientRect().top) : null,
    targetTop: target ? Math.round(target.getBoundingClientRect().top) : null,
    vvOffset: Math.round(viewport?.offsetTop ?? 0),
    vvPage: Math.round(viewport?.pageTop ?? 0),
    vvHeight: Math.round(viewport?.height ?? 0),
    innerHeight: window.innerHeight,
    active: describe(document.activeElement),
    scrollers: scrollers().map((el) => ({
      id: shortClass(el) || el.tagName.toLowerCase(),
      top: Math.round(el.scrollTop),
    })),
  };
}

function changed(sample: Sample, base: Sample) {
  return JSON.stringify({ ...sample, t: 0, kind: "" }) !== JSON.stringify({ ...base, t: 0, kind: "" });
}

/** Dev-only. Open any client page with ?debugScroll=1 and tap. Each tap posts a timeline of what moved. */
export function ScrollJumpProbe() {
  useEffect(() => {
    if (!new URLSearchParams(window.location.search).has("debugScroll")) return;

    const badge = document.createElement("pre");
    badge.setAttribute("data-scroll-probe", "");
    badge.style.cssText =
      "position:fixed;left:8px;bottom:8px;z-index:9999;margin:0;max-width:70vw;padding:6px 8px;border-radius:8px;background:rgba(0,0,0,.78);color:#fff;font:11px/1.35 ui-monospace,monospace;pointer-events:none;white-space:pre-wrap";
    badge.textContent = "scroll probe";
    document.body.appendChild(badge);

    let target: Element | null = null;
    let pointerType = "";
    let started = 0;
    let base: Sample | null = null;
    const samples: Sample[] = [];
    let shifts = 0;
    let timers: number[] = [];

    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        shifts += (entry as PerformanceEntry & { value?: number }).value ?? 0;
      }
    });
    try {
      observer.observe({ type: "layout-shift", buffered: false });
    } catch {
      // Older WebKit builds omit this entry type.
    }

    function note(kind: string) {
      if (!base) return;
      const sample = read(kind, started, target, pointerType);
      samples.push(sample);
      const last = samples[samples.length - 1];
      badge.textContent = [
        last.kind,
        `scroll ${base.scrollers.map((item) => item.top).join(",")} → ${last.scrollers.map((item) => item.top).join(",") || "none"}`,
        `heading ${base.headingTop} → ${last.headingTop}`,
        `target ${base.targetTop} → ${last.targetTop}`,
        `shell ${base.shellTop} → ${last.shellTop}`,
        `vv ${base.vvOffset}/${base.vvHeight} → ${last.vvOffset}/${last.vvHeight}`,
        `shift ${shifts.toFixed(3)}`,
      ].join("\n");
    }

    function finish() {
      if (!base) return;
      const interesting = samples.filter((sample) => changed(sample, base!));
      const report = {
        href: window.location.pathname + window.location.search,
        target: describe(target),
        shifts: Number(shifts.toFixed(4)),
        base,
        changes: interesting,
      };
      console.log("[scroll-jump]", report);
      fetch("/api/debug-scroll", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(report),
        keepalive: true,
      }).catch(() => {});
    }

    function onDown(event: Event) {
      const pointer = event as PointerEvent;
      if (pointer.pointerType === "mouse") return;
      timers.forEach((id) => window.clearTimeout(id));
      timers = [];
      target = event.target instanceof Element ? event.target : null;
      pointerType = event instanceof PointerEvent ? event.pointerType : "";
      started = performance.now();
      shifts = 0;
      samples.length = 0;
      base = read("down", started, target, pointerType);
      samples.push(base);
      note("down");
      for (const delay of [0, 32, 100, 250, 500, 800]) {
        timers.push(window.setTimeout(() => note(`+${delay}`), delay));
      }
      timers.push(window.setTimeout(finish, 850));
    }

    const onScroll = () => note("scroll");
    const onViewportScroll = () => note("vv-scroll");
    const onViewportResize = () => note("vv-resize");
    const onFocus = () => note("focus");

    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("scroll", onScroll, true);
    window.visualViewport?.addEventListener("scroll", onViewportScroll);
    window.visualViewport?.addEventListener("resize", onViewportResize);
    document.addEventListener("focusin", onFocus, true);

    return () => {
      timers.forEach((id) => window.clearTimeout(id));
      observer.disconnect();
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("scroll", onScroll, true);
      window.visualViewport?.removeEventListener("scroll", onViewportScroll);
      window.visualViewport?.removeEventListener("resize", onViewportResize);
      document.removeEventListener("focusin", onFocus, true);
      badge.remove();
    };
  }, []);

  return null;
}
