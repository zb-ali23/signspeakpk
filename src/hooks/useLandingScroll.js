import { useEffect, useLayoutEffect } from "react";

const REVEAL_THRESHOLD = 0.17;
const TARGET = "[data-landing-reveal]";

export function useLandingReveals(page, reducedMotion) {
  useLayoutEffect(() => {
    const root = page.current;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (typeof IntersectionObserver !== "function" || reducedMotion || motion.matches) return;

    let observer;
    const waiting = new Set();

    function show(target, animate = false) {
      waiting.delete(target);
      observer?.unobserve(target);
      target.removeAttribute("data-landing-pending");
      target.setAttribute("data-landing-revealed", animate ? "animated" : "instant");
    }

    function showDestination(id) {
      const destination = document.getElementById(id);
      if (!destination || id === "landing-main" || !root.contains(destination)) return;
      const parent = destination.closest(TARGET);
      if (parent) show(parent);
      for (const target of destination.querySelectorAll(TARGET)) show(target);
    }

    function revealAnchor() { showDestination(window.location.hash.slice(1)); }
    function revealLink(event) {
      const href = event.target.closest("a")?.getAttribute("href");
      if (href?.startsWith("#")) showDestination(href.slice(1));
    }
    function revealFocus(event) {
      const target = event.target.closest(TARGET);
      if (target && root.contains(target)) show(target);
    }
    function stopWaiting() {
      for (const target of waiting) show(target);
    }
    function recoverVisibleContent() {
      for (const target of waiting) {
        const { top, bottom, height } = target.getBoundingClientRect();
        const visibleHeight = Math.min(bottom, window.innerHeight) - Math.max(top, 0);
        if (height && visibleHeight / height >= REVEAL_THRESHOLD) {
          show(target, !motion.matches && !target.closest('[aria-hidden="true"]'));
        }
      }
    }

    try {
      observer = new IntersectionObserver((entries) => {
        for (const entry of entries) {
          if (!waiting.has(entry.target)) continue;
          if (motion.matches || entry.target.closest('[aria-hidden="true"]')) {
            show(entry.target);
          } else if (entry.intersectionRatio >= REVEAL_THRESHOLD) {
            show(entry.target, true);
          } else if (!entry.isIntersecting && entry.boundingClientRect.top >= window.innerHeight) {
            // Arm offscreen elements only after the observer confirms it is working.
            entry.target.setAttribute("data-landing-pending", "");
          }
        }
      }, { threshold: [0, REVEAL_THRESHOLD] });

      for (const target of root.querySelectorAll(`${TARGET}:not([data-landing-revealed])`)) {
        if (target.closest('[aria-hidden="true"]')) continue;
        waiting.add(target);
        const { top } = target.getBoundingClientRect();
        if (top < window.innerHeight) show(target);
        else observer.observe(target);
      }
    } catch {
      stopWaiting();
      observer?.disconnect();
      return;
    }

    revealAnchor();
    root.addEventListener("click", revealLink, true);
    root.addEventListener("focusin", revealFocus);
    window.addEventListener("hashchange", revealAnchor);
    window.addEventListener("scrollend", recoverVisibleContent);
    motion.addEventListener("change", stopWaiting);
    return () => {
      observer.disconnect();
      for (const target of waiting) target.removeAttribute("data-landing-pending");
      root.removeEventListener("click", revealLink, true);
      root.removeEventListener("focusin", revealFocus);
      window.removeEventListener("hashchange", revealAnchor);
      window.removeEventListener("scrollend", recoverVisibleContent);
      motion.removeEventListener("change", stopWaiting);
    };
  }, [page, reducedMotion]);
}

export function useActiveLandingSection(page, header, links, setActiveSection) {
  useEffect(() => {
    const sections = links.map(([id]) => document.getElementById(id)).filter(Boolean);
    const root = page.current;
    const navigation = header.current;
    if (!root || !navigation) return;
    let marker;
    let observer;
    let previous;

    function updateSection() {
      if (!root.isConnected) return;
      let active = "";
      for (const section of sections) {
        if (section.getBoundingClientRect().top <= marker + 2) active = section.id;
      }
      if (active !== previous) {
        previous = active;
        setActiveSection(active);
      }
    }

    function connect() {
      if (!root.isConnected) return;
      observer?.disconnect();
      const height = window.innerHeight;
      const headerBottom = navigation.getBoundingClientRect().bottom;
      marker = Math.max(0, Math.min(height - 2, Math.round(headerBottom + height * 0.22)));
      root.style.setProperty("--landing-anchor-offset", `${navigation.offsetHeight + 16}px`);
      updateSection();
      if (typeof IntersectionObserver !== "function") return;
      try {
        observer = new IntersectionObserver(updateSection, {
          rootMargin: `-${marker}px 0px -${height - marker - 2}px 0px`,
        });
        // Also observe the sections between navigation links to handle jumps past a destination.
        root.querySelectorAll("#landing-main > *, .landing-footer").forEach(section => observer.observe(section));
      } catch {
        observer?.disconnect();
      }
    }

    connect();
    const entryHash = window.location.hash;
    const destination = document.getElementById(entryHash.slice(1));
    // The browser can resolve the initial fragment before React mounts the landing page.
    const initialAnchor = root.contains(destination) ? requestAnimationFrame(() => {
      if (destination.isConnected && window.location.hash === entryHash && window.scrollY === 0) {
        destination.scrollIntoView({ block: "start", behavior: "instant" });
      }
    }) : 0;
    const headerResize = typeof ResizeObserver === "function" ? new ResizeObserver(connect) : null;
    headerResize?.observe(navigation);
    window.addEventListener("resize", connect);
    window.addEventListener("hashchange", updateSection);
    window.addEventListener("scrollend", updateSection);
    return () => {
      cancelAnimationFrame(initialAnchor);
      observer?.disconnect();
      headerResize?.disconnect();
      window.removeEventListener("resize", connect);
      window.removeEventListener("hashchange", updateSection);
      window.removeEventListener("scrollend", updateSection);
    };
  }, [page, header, links, setActiveSection]);
}
