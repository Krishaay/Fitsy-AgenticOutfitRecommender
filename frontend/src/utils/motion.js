import { useRef } from "react";
import gsap from "gsap";
import { Flip } from "gsap/Flip";
import { useGSAP } from "@gsap/react";

gsap.registerPlugin(useGSAP, Flip);

export const DURATION = 0.45;
export const EASE = "power3.out";

// False for people who have asked their system to reduce motion
export const motionAllowed = () =>
  window.matchMedia("(prefers-reduced-motion: no-preference)").matches;

// Animate into the element's normal position. The end state is spelled out so an
// interrupted animation can never leave something half faded.
export function enter(targets, from, to = {}) {
  return gsap.fromTo(
    targets,
    { opacity: 0, ...from },
    {
      opacity: 1,
      x: 0,
      y: 0,
      scale: 1,
      rotation: 0,
      duration: DURATION,
      ease: EASE,
      overwrite: true,
      clearProps: "transform,opacity",
      ...to,
    }
  );
}

// Sections of a page or panel rise in one after another
export function usePageEnter(ref, dependencies = []) {
  useGSAP(() => {
    if (!motionAllowed()) return;
    enter(ref.current.children, { y: 24 }, { stagger: 0.08 });
  }, { scope: ref, dependencies });
}

// Motion for a grid of cards marked with data-id. New cards stagger in, and
// removeCard() shrinks one away while the rest slide into its place.
export function useCardGrid(gridRef, ready, data) {
  const shown = useRef(new Set()); // cards that have already animated in
  const flipState = useRef(null); // card positions from just before a removal

  useGSAP(() => {
    if (!ready) {
      shown.current.clear();
      return;
    }

    const cards = gsap.utils.toArray("[data-id]", gridRef.current);

    if (flipState.current) {
      Flip.from(flipState.current, { targets: cards, duration: DURATION, ease: "power2.inOut" });
      flipState.current = null;
    }

    // Only new cards animate, so refreshing the data never replays the entrance
    const key = (card) => `${card.dataset.id}:${card.dataset.state}`;
    const fresh = cards.filter((card) => !shown.current.has(key(card)));
    fresh.forEach((card) => shown.current.add(key(card)));
    if (fresh.length && motionAllowed()) {
      enter(fresh, { y: 30, scale: 0.94 }, { stagger: 0.08 });
    }
  }, { dependencies: [ready, data] });

  // Call this, then drop the item from state
  return async function removeCard(id) {
    const card = gridRef.current?.querySelector(`[data-id="${id}"]`);
    if (!card || !motionAllowed()) return;
    await gsap.to(card, { opacity: 0, scale: 0.8, duration: 0.25, ease: "power2.in" });
    if (card.isConnected) {
      const others = gsap.utils.toArray("[data-id]", gridRef.current).filter((el) => el !== card);
      flipState.current = Flip.getState(others);
    }
  };
}

export { gsap, Flip, useGSAP };
