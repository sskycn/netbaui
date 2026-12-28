const placements = ['top', 'bottom', 'left', 'right', 'bottom-start', 'bottom-end', 'top-start', 'top-end'];

export function placement(value) {
  if (!placements.includes(value)) throw new TypeError('Invalid placement');
  return value;
}

// Use one collision policy for native top-layer popovers and fixed fallbacks.
export function position(anchor, node, side) {
  const controller = new AbortController();
  let frame, movement;
  const gap = 8;
  const view = window.visualViewport;
  const schedule = () => { frame ??= requestAnimationFrame(layout); };
  const resize = new ResizeObserver(schedule);
  resize.observe(anchor);
  resize.observe(node);
  for (const target of [window, view]) {
    const config = { capture: true, passive: true, signal: controller.signal };
    target?.addEventListener('resize', schedule, config);
    target?.addEventListener('scroll', schedule, config);
  }

  function layout() {
    frame = null;
    const a = anchor.getBoundingClientRect();
    const b = node.getBoundingClientRect();
    const left = (view?.offsetLeft ?? 0) + gap;
    const top = (view?.offsetTop ?? 0) + gap;
    const width = (view?.width ?? innerWidth) - gap * 2;
    const height = (view?.height ?? innerHeight) - gap * 2;
    const right = left + width, bottom = top + height;
    let [edge, align] = side.split('-');
    const rooms = { left: a.left - left, right: right - a.right, top: a.top - top, bottom: bottom - a.bottom };
    const opposite = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' }[edge];
    const horizontal = edge === 'left' || edge === 'right';
    if (rooms[edge] < (horizontal ? b.width : b.height) + gap && rooms[opposite] > rooms[edge]) edge = opposite;
    let x = a.left + (a.width - b.width) / 2;
    let y = a.top + (a.height - b.height) / 2;
    if (horizontal) {
      x = edge === 'left' ? a.left - b.width - gap : a.right + gap;
    } else {
      if (align) x = (align === 'end') !== (getComputedStyle(anchor).direction === 'rtl') ? a.right - b.width : a.left;
      y = edge === 'top' ? a.top - b.height - gap : a.bottom + gap;
    }
    // Observe departure from the last anchor rectangle, including layout shifts without a resize.
    movement?.disconnect();
    if (a.width && a.height && a.left >= 0 && a.top >= 0 && a.right <= innerWidth && a.bottom <= innerHeight) {
      const margins = [a.top, innerWidth - a.right, innerHeight - a.bottom, a.left].map(n => -Math.floor(n) + 'px');
      movement = new IntersectionObserver(([entry]) => {
        if (controller.signal.aborted) return;
        const rect = entry.boundingClientRect;
        if (Math.abs(rect.x - a.x) >= 1 || Math.abs(rect.y - a.y) >= 1) schedule();
      }, { rootMargin: margins.join(' '), threshold: 1 });
      movement.observe(anchor);
    }
    Object.assign(node.style, {
      maxWidth: Math.max(0, width) + 'px', maxHeight: Math.max(0, height) + 'px',
      left: Math.max(left, Math.min(right - b.width, x)) + 'px',
      top: Math.max(top, Math.min(bottom - b.height, y)) + 'px'
    });
  }
  layout();
  return () => {
    controller.abort();
    resize.disconnect();
    movement?.disconnect();
    if (frame != null) cancelAnimationFrame(frame);
  };
}
