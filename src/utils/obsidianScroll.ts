const IDLE_HOVER_FADE_MS = 1200;
const ACTIVE_SCROLL_FADE_MS = 1000;
const EDGE_SCROLL_FADE_MS = 450;
const ROOT_EDGE_HOVER_PX = 28;

let initialized = false;

function isScrollable(el: HTMLElement): boolean {
  return el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1;
}

function findScrollableContainers(target: EventTarget | null): HTMLElement[] {
  const results: HTMLElement[] = [];
  let node = target instanceof Element ? target : null;
  while (node) {
    if (node instanceof HTMLElement && node.classList.contains('obsidian-scroll')) {
      results.push(node);
    }
    node = node.parentElement;
  }
  return results;
}

/**
 * Registers a single lightweight global event delegation controller for all
 * `.obsidian-scroll` containers AND the main page root scroller (`html`/`body`).
 *
 * - Visible on hover/move inside a scrollable container (or near window right edge for root),
 *   fading after ~1200ms idle.
 * - Visible while actively scrolling; shortens fade-out to ~450ms when hitting a scroll edge.
 * - Immediately begins 450ms CSS fade-out when pointer leaves the container or window.
 */
export function initObsidianScroll(): void {
  if (initialized || typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }
  initialized = true;

  const timers = new WeakMap<HTMLElement, number>();
  const lastPos = new WeakMap<HTMLElement, { left: number; top: number }>();

  const setActiveAttr = (el: HTMLElement, active: boolean) => {
    const isRoot = el === document.documentElement || el === document.body;
    if (active) {
      el.setAttribute('data-sb-active', 'true');
      if (isRoot && document.body) {
        document.documentElement.setAttribute('data-sb-active', 'true');
        document.body.setAttribute('data-sb-active', 'true');
      }
    } else {
      el.removeAttribute('data-sb-active');
      if (isRoot && document.body) {
        document.documentElement.removeAttribute('data-sb-active');
        document.body.removeAttribute('data-sb-active');
      }
    }
  };

  const clearTimer = (el: HTMLElement) => {
    const existing = timers.get(el);
    if (existing !== undefined) {
      window.clearTimeout(existing);
      timers.delete(el);
    }
  };

  const deactivate = (el: HTMLElement) => {
    clearTimer(el);
    setActiveAttr(el, false);
  };

  const activate = (el: HTMLElement, fadeDelayMs: number) => {
    if (!isScrollable(el)) {
      deactivate(el);
      return;
    }
    setActiveAttr(el, true);
    clearTimer(el);
    const id = window.setTimeout(() => {
      timers.delete(el);
      setActiveAttr(el, false);
    }, fadeDelayMs);
    timers.set(el, id);
  };

  const handlePointerActivity = (e: MouseEvent) => {
    const containers = findScrollableContainers(e.target);
    for (const el of containers) {
      if (isScrollable(el)) {
        activate(el, IDLE_HOVER_FADE_MS);
      }
    }

    // Reveal main page floating pill thumb when pointer hovers near the right scrollbar edge
    const root = document.documentElement;
    if (e.clientX >= window.innerWidth - ROOT_EDGE_HOVER_PX && isScrollable(root)) {
      activate(root, IDLE_HOVER_FADE_MS);
    }
  };

  const handleMouseOut = (e: MouseEvent) => {
    const containers = findScrollableContainers(e.target);
    const related = e.relatedTarget instanceof Node ? e.relatedTarget : null;
    for (const el of containers) {
      if (!related || !el.contains(related)) {
        deactivate(el);
      }
    }
    if (!related) {
      deactivate(document.documentElement);
    }
  };

  const handleScroll = (e: Event) => {
    const target = e.target;
    let el: HTMLElement | null = null;

    if (
      target === window ||
      target === document ||
      target === document.documentElement ||
      target === document.body
    ) {
      el = (document.scrollingElement as HTMLElement | null) ?? document.documentElement;
    } else if (target instanceof HTMLElement && target.classList.contains('obsidian-scroll')) {
      el = target;
    }

    if (!el || !isScrollable(el)) return;

    const canScrollX = el.scrollWidth > el.clientWidth + 1;
    const canScrollY = el.scrollHeight > el.clientHeight + 1;
    const curLeft = el.scrollLeft;
    const curTop = el.scrollTop;
    const prev = lastPos.get(el);
    lastPos.set(el, { left: curLeft, top: curTop });

    const movedX = prev ? curLeft !== prev.left : false;
    const movedY = prev ? curTop !== prev.top : false;

    const atXEdge = canScrollX && (curLeft <= 1 || curLeft + el.clientWidth >= el.scrollWidth - 1);
    const atYEdge = canScrollY && (curTop <= 1 || curTop + el.clientHeight >= el.scrollHeight - 1);

    let hitEdge = false;
    if (movedX && !movedY) {
      hitEdge = atXEdge;
    } else if (movedY && !movedX) {
      hitEdge = atYEdge;
    } else {
      hitEdge = atXEdge || atYEdge;
    }

    activate(el, hitEdge ? EDGE_SCROLL_FADE_MS : ACTIVE_SCROLL_FADE_MS);
  };

  document.addEventListener('mouseover', handlePointerActivity, { passive: true });
  document.addEventListener('mousemove', handlePointerActivity, { passive: true });
  document.addEventListener('mouseout', handleMouseOut, { passive: true });
  document.addEventListener('scroll', handleScroll, { capture: true, passive: true });
  window.addEventListener('scroll', handleScroll, { passive: true });
}
