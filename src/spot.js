// Spotlight shared by the tour and Find it: dims the window except one element,
// rings it, and puts a small arrow under it.

// Page pixels for an element, undoing the text-size zoom so fixed boxes line up with it.
export function boxOf(el, pad = 6) {
  const z = parseFloat(document.documentElement.style.zoom) || 1;
  const b = el.getBoundingClientRect();
  return { top: b.top / z - pad, left: b.left / z - pad, width: b.width / z + pad * 2, height: b.height / z + pad * 2 };
}

let raf = 0;
// Put the spotlight on target (or remove it with null). ping makes the ring blink.
// onMove(box, viewportHeight) runs whenever the target moves, so the tour card can get out of its way.
export function spotOn(target, ping = false, onMove = null) {
  let sp = document.getElementById('tourSpot');
  cancelAnimationFrame(raf);
  if (!target) { if (sp) sp.remove(); return; }
  if (!sp) {
    sp = document.createElement('div'); sp.id = 'tourSpot'; sp.className = 'tourspot'; sp.setAttribute('aria-hidden', 'true');
    sp.innerHTML = '<div class="tourarrow"></div>';
    document.body.appendChild(sp);
  }
  sp.classList.toggle('ping', !!ping);
  // Follow the target every frame, so it stays put when the page shifts (opening Settings, resizing, counts loading).
  let last = '';
  const place = () => {
    const r = boxOf(target);
    const key = [r.top, r.left, r.width, r.height].join();
    if (key !== last) {
      last = key;
      Object.assign(sp.style, { top: r.top + 'px', left: r.left + 'px', width: r.width + 'px', height: r.height + 'px' });
      // Near the bottom of the window, the arrow goes above and points down.
      const z = parseFloat(document.documentElement.style.zoom) || 1;
      sp.classList.toggle('up', r.top + r.height > window.innerHeight / z - 70);
      if (onMove) onMove(r, window.innerHeight / z);
    }
    raf = requestAnimationFrame(place);
  };
  place();
}

// Open any closed sections around el and scroll it into view.
export function reveal(el) {
  for (let d = el.closest('details:not([open])'); d; d = d.parentElement && d.parentElement.closest('details:not([open])')) d.open = true;
  // Bring it near the top (below the header), so the tour card at the bottom never sits on it.
  el.style.scrollMarginTop = '110px';
  // Far away (a long Log)? Jump straight there; smooth scrolling would still be moving when the spotlight lands.
  const far = Math.abs(el.getBoundingClientRect().top) > window.innerHeight * 1.5;
  el.scrollIntoView({ block: 'start', behavior: far ? 'auto' : 'smooth' });
}

let backTimer = 0;
// Reveal el, spotlight it for ms, then hand back to then() (or clear).
export function pointAt(el, ms = 3000, then = null, onMove = null) {
  clearTimeout(backTimer);
  reveal(el);
  backTimer = setTimeout(() => {
    spotOn(el, true, onMove);
    backTimer = setTimeout(() => (then ? then() : spotOn(null)), ms);
  }, 450);
}
export const cancelPoint = () => clearTimeout(backTimer);
