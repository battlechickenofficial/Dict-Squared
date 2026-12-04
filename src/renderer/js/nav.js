// Spatial navigation: arrow keys / D-pad move focus to the nearest control in that direction.
// Containers marked data-navscope="<priority>" limit where focus can go (the highest visible one wins,
// so a popup or dialog traps focus while it is open).

const FOCUSABLE = 'button:not([disabled]), a[href], input:not([disabled]):not([type=hidden]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

function visible(el) {
  if (!el.isConnected) return false;
  const r = el.getBoundingClientRect();
  if (r.width < 1 || r.height < 1) return false;
  const cs = getComputedStyle(el);
  return cs.visibility !== 'hidden' && cs.display !== 'none' && !el.closest('[inert]');
}

export function activeScope() {
  let best = null, bp = -Infinity;
  for (const el of document.querySelectorAll('[data-navscope]')) {
    const p = Number(el.dataset.navscope) || 0;
    if (p >= bp && visible(el)) { best = el; bp = p; }
  }
  return best || document.body;
}

export function focusables(scope = activeScope()) {
  return [...scope.querySelectorAll(FOCUSABLE)].filter((el) => visible(el) && !el.closest('[data-nonav]'));
}

export function markKeyboard(on = true) { document.body.classList.toggle('kbd', on); }

export function focusEl(el) {
  if (!el) return false;
  el.focus({ preventScroll: true });
  el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: document.documentElement.dataset.anim === 'off' ? 'auto' : 'smooth' });
  return true;
}

export function focusFirst(scope = activeScope()) {
  const auto = scope.querySelector('[data-autofocus]');
  if (auto && visible(auto)) return focusEl(auto);
  return focusEl(focusables(scope)[0]);
}

/** Moves focus in a direction. Returns true if focus moved. */
export function move(dir) {
  const scope = activeScope();
  const list = focusables(scope);
  const cur = document.activeElement;
  if (!cur || !scope.contains(cur) || cur === document.body) return focusFirst(scope);
  const a = cur.getBoundingClientRect();
  const ac = { x: a.left + a.width / 2, y: a.top + a.height / 2 };
  let best = null, bestScore = Infinity;
  for (const el of list) {
    if (el === cur) continue;
    const b = el.getBoundingClientRect();
    const bc = { x: b.left + b.width / 2, y: b.top + b.height / 2 };
    let primary, overlap, cross;
    if (dir === 'left' || dir === 'right') {
      primary = dir === 'right' ? b.left - a.right : a.left - b.right;
      if (primary < -a.width / 2) continue;
      overlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      cross = overlap > 0 ? 0 : Math.abs(bc.y - ac.y);
    } else {
      primary = dir === 'down' ? b.top - a.bottom : a.top - b.bottom;
      if (primary < -a.height / 2) continue;
      overlap = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      cross = overlap > 0 ? 0 : Math.abs(bc.x - ac.x);
    }
    const score = Math.max(0, primary) + cross * 2.2 + (overlap > 0 ? 0 : 30);
    if (score < bestScore) { bestScore = score; best = el; }
  }
  return best ? focusEl(best) : false;
}

/** Should an arrow key stay inside a text field instead of moving focus? */
export function keepsArrow(el, key) {
  if (!el) return false;
  const tag = el.tagName;
  if (tag === 'INPUT' && el.type === 'range') return key === 'ArrowLeft' || key === 'ArrowRight';
  if (tag === 'INPUT' && /^(text|search|url|number|password|)$/.test(el.type)) {
    if (key === 'ArrowLeft') return el.selectionStart > 0 || el.selectionEnd > 0;
    if (key === 'ArrowRight') return el.selectionEnd < el.value.length;
    return false;
  }
  if (tag === 'TEXTAREA') {
    const v = el.value;
    if (key === 'ArrowUp') return v.lastIndexOf('\n', el.selectionStart - 1) >= 0;
    if (key === 'ArrowDown') return v.indexOf('\n', el.selectionEnd) >= 0;
    if (key === 'ArrowLeft') return el.selectionStart > 0;
    return el.selectionEnd < v.length;
  }
  return el.isContentEditable;
}

/** Controller "left/right" on a slider changes its value. */
export function nudgeRange(el, dir) {
  if (!el || el.tagName !== 'INPUT' || el.type !== 'range') return false;
  if (dir === 'left') el.stepDown(); else el.stepUp();
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
}
