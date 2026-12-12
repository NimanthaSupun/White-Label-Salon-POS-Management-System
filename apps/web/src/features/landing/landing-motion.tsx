"use client";

import { useEffect, useRef, type ReactNode } from "react";

const clamp = (value: number, maximum = 1) =>
  Math.min(maximum, Math.max(0, value));
let landingSeen = false;

function mountMotion(landing: HTMLDivElement) {
  const hero = landing.querySelector<HTMLElement>(".hero");
  const gallery = landing.querySelector<HTMLElement>(".gallery");
  const sticky = gallery?.querySelector<HTMLElement>(".sticky-gallery");
  const rail = gallery?.querySelector<HTMLElement>(".rail");
  const progress = gallery?.querySelector<HTMLElement>(".progress i");
  const workflow = landing.querySelector<HTMLElement>(".workflow");
  const workflowStage =
    workflow?.querySelector<HTMLElement>(".workflow-sticky");
  const workflowTitle =
    workflowStage?.querySelector<HTMLElement>(".workflow-title");
  const workflowSteps = workflowStage?.querySelector<HTMLElement>(".steps");
  const statement = landing.querySelector<HTMLElement>("#statement");
  const replay = landing.querySelector<HTMLButtonElement>(".replay");

  if (
    !hero ||
    !gallery ||
    !sticky ||
    !rail ||
    !progress ||
    !workflow ||
    !workflowStage ||
    !workflowTitle ||
    !workflowSteps ||
    !statement ||
    !replay
  ) {
    return;
  }

  const words = Array.from(statement.children) as HTMLElement[];
  const petalField = landing.querySelector<HTMLElement>(".petal-field");
  const petals = Array.from(
    petalField?.querySelectorAll<HTMLElement>(".petal") ?? [],
  );
  const steps = Array.from(workflow.querySelectorAll<HTMLElement>(".step"));
  const panels = Array.from(rail.children) as HTMLElement[];
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const desktop = window.matchMedia(
    "(min-width: 768px) and (min-height: 620px)",
  );
  const listeners = new AbortController();
  const options = { signal: listeners.signal };
  let travel = 0;
  let frame = 0;
  let layoutNeeded = false;
  let galleryTop = 0;
  let workflowTop = 0;

  function clearGallery() {
    landing.removeAttribute("data-gallery-motion");
    gallery?.style.removeProperty("--gallery-height");
    rail?.style.removeProperty("transform");
    progress?.style.removeProperty("transform");
    travel = 0;
  }

  function clearWorkflow() {
    landing.removeAttribute("data-workflow-motion");
    workflow?.style.removeProperty("--workflow-inset");
    workflow?.style.removeProperty("--workflow-title");
    for (const step of steps) {
      step.style.removeProperty("--step-opacity");
      step.style.removeProperty("--step-shift");
    }
  }

  function layout() {
    if (
      !gallery ||
      !sticky ||
      !rail ||
      !workflowStage ||
      !workflowTitle ||
      !workflowSteps
    )
      return;
    if (!desktop.matches || reduced.matches) {
      clearGallery();
      clearWorkflow();
      return;
    }

    landing.setAttribute("data-gallery-motion", "");
    landing.setAttribute("data-workflow-motion", "");
    travel = Math.max(0, rail.scrollWidth - sticky.clientWidth);
    if (
      travel > 0 &&
      panels.every((panel) => panel.scrollHeight <= panel.clientHeight + 1)
    ) {
      gallery.style.setProperty(
        "--gallery-height",
        `${sticky.offsetHeight + travel}px`,
      );
      galleryTop = Number.parseFloat(getComputedStyle(sticky).top);
    } else {
      clearGallery();
    }

    // Translated cards can extend past the frame during setup. Measure their layout heights.
    const workflowStyle = getComputedStyle(workflowStage);
    const workflowSpace =
      workflowStage.clientHeight -
      Number.parseFloat(workflowStyle.paddingTop) -
      Number.parseFloat(workflowStyle.paddingBottom);
    if (
      workflowTitle.offsetHeight + workflowSteps.offsetHeight >
      workflowSpace + 1
    ) {
      clearWorkflow();
    } else {
      workflowTop = Number.parseFloat(workflowStyle.top);
    }
  }

  function paint() {
    if (
      !statement ||
      !gallery ||
      !rail ||
      !progress ||
      !workflow ||
      !workflowStage
    )
      return;
    if (reduced.matches) return;

    // Read the scene geometry before applying transforms and paint changes.
    const viewport = window.innerHeight;
    const statementY = statement.getBoundingClientRect().top;
    const petalY =
      window.innerWidth >= 768
        ? petalField?.getBoundingClientRect().top
        : undefined;
    const galleryY = travel ? gallery.getBoundingClientRect().top : 0;
    const workflowActive = landing.hasAttribute("data-workflow-motion");
    const workflowY = workflowActive ? workflow.getBoundingClientRect().top : 0;
    const workflowTravel = workflowActive
      ? workflow.offsetHeight - workflowStage.offsetHeight
      : 0;

    const statementProgress = clamp(
      (viewport * 0.88 - statementY) / (viewport * 0.65),
    );
    for (const [index, word] of words.entries()) {
      const emphasis = clamp(
        statementProgress * 1.35 - (index / words.length) * 0.35,
      );
      // Keep the large red text readable on the light manifesto background.
      word.style.opacity = String(0.58 + 0.42 * emphasis);
    }

    if (petalY !== undefined) {
      for (const [index, petal] of petals.entries()) {
        const drift = (viewport - petalY) * (0.04 + index * 0.025) - 40;
        petal.style.setProperty("--drift", `${drift}px`);
      }
    }

    if (travel) {
      const ratio = clamp((galleryTop - galleryY) / travel);
      rail.style.transform = `translate3d(${-travel * ratio}px, 0, 0)`;
      progress.style.transform = `scaleX(${ratio})`;
    }

    if (workflowTravel > 0) {
      const ratio = clamp((workflowTop - workflowY) / workflowTravel);
      const expansion = clamp(ratio / 0.72);
      workflow.style.setProperty(
        "--workflow-inset",
        `${31 * (1 - expansion)}% ${38 * (1 - expansion)}%`,
      );
      workflow.style.setProperty(
        "--workflow-title",
        expansion > 0.78 ? "white" : "var(--ink)",
      );
      for (const [index, step] of steps.entries()) {
        const entrance = clamp((ratio - 0.6 - index * 0.08) / 0.18);
        step.style.setProperty("--step-opacity", String(entrance));
        step.style.setProperty("--step-shift", `${36 * (1 - entrance)}px`);
      }
    }
  }

  function schedule() {
    if (frame) return;
    frame = window.requestAnimationFrame(() => {
      frame = 0;
      if (layoutNeeded) {
        layoutNeeded = false;
        layout();
      }
      paint();
    });
  }

  function refresh() {
    layoutNeeded = true;
    schedule();
  }

  function stopEntrance() {
    hero?.removeAttribute("data-playing");
  }

  function playEntrance() {
    if (!hero || reduced.matches) return;
    stopEntrance();
    // Restart the same keyframes for the replay button.
    void hero.offsetWidth;
    hero.setAttribute("data-playing", "");
  }

  function replayEntrance() {
    window.scrollTo({ top: 0, behavior: "instant" });
    hero?.focus({ preventScroll: true });
    playEntrance();
  }

  function focusPanel(event: FocusEvent) {
    if (!gallery || !sticky || !rail || !travel) return;
    const panel = (event.target as HTMLElement | null)?.closest<HTMLElement>(
      ".feature",
    );
    if (!panel) return;

    const view = sticky.getBoundingClientRect();
    const bounds = panel.getBoundingClientRect();
    if (bounds.left >= view.left - 1 && bounds.right <= view.right + 1) return;

    // Move the native vertical scroll to the point where the entire focused panel fits.
    const galleryStart =
      window.scrollY + gallery.getBoundingClientRect().top - galleryTop;
    const distance =
      bounds.left < view.left
        ? panel.offsetLeft
        : panel.offsetLeft + panel.offsetWidth - sticky.clientWidth;
    window.scrollTo({
      top: galleryStart + clamp(distance, travel),
      behavior: "instant",
    });
    paint();
  }

  function restoreMotionPreference() {
    if (reduced.matches) {
      stopEntrance();
      for (const word of words) word.style.removeProperty("opacity");
    }
    refresh();
  }

  replay.hidden = false;
  replay.addEventListener("click", replayEntrance, options);
  hero.addEventListener(
    "animationend",
    (event) => {
      if (event.animationName === "salon-settle") stopEntrance();
    },
    options,
  );
  rail.addEventListener("focusin", focusPanel, options);
  window.addEventListener("scroll", schedule, { ...options, passive: true });
  window.addEventListener("resize", refresh, options);
  window.addEventListener("hashchange", stopEntrance, options);
  window.addEventListener("pagehide", stopEntrance, options);
  window.addEventListener("pageshow", refresh, options);
  reduced.addEventListener("change", restoreMotionPreference, options);

  layout();
  paint();

  return {
    playEntrance,
    cleanup() {
      listeners.abort();
      window.cancelAnimationFrame(frame);
      stopEntrance();
      clearGallery();
      clearWorkflow();
      for (const word of words) word.style.removeProperty("opacity");
      if (replay) replay.hidden = true;
    },
  };
}

export function LandingMotion({ children }: { children: ReactNode }) {
  const scope = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const landing = scope.current;
    if (!landing) return;
    const initialHash = window.location.hash;
    const motion = mountMotion(landing);
    const frame = requestAnimationFrame(() => {
      if (landingSeen) return;
      landingSeen = true;
      const navigation = performance.getEntriesByType("navigation")[0] as
        PerformanceNavigationTiming | undefined;
      if (
        initialHash &&
        initialHash === window.location.hash &&
        navigation?.type !== "back_forward"
      ) {
        const anchor = document.getElementById(initialHash.slice(1));
        if (anchor && landing.contains(anchor)) {
          // Pinning changes the height above deep links after the initial HTML renders.
          anchor.scrollIntoView({ block: "start", behavior: "instant" });
        }
        return;
      }
      if (
        !window.location.hash &&
        window.scrollY < 2 &&
        navigation?.type !== "back_forward" &&
        document.visibilityState === "visible" &&
        !landing.contains(document.activeElement)
      )
        motion?.playEntrance();
    });

    return () => {
      cancelAnimationFrame(frame);
      motion?.cleanup();
    };
  }, []);

  return (
    <div className="salon-landing" ref={scope}>
      {children}
    </div>
  );
}
