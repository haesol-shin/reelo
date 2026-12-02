import type { Page } from '@playwright/test';

export type FocusFinding = {
  state: string;
  control: string;
  issue: string;
};

type Point = { x: number; y: number };
type Box = { left: number; right: number; top: number; bottom: number };
type RGB = [number, number, number];
type Radii = [number, number][];
type RGBA = [number, number, number, number];
type PaintProbe = Point & { side: string; normal: Point; cover?: string };
type PaintRing = { host: string; color: RGB; width: number; probes: PaintProbe[] };
type Stroke = {
  kind: 'outline' | 'box-shadow' | 'border';
  box: Box;
  radii: Radii;
  width: number;
  outerOffset: number;
  color: RGBA;
  solid: boolean;
};
type Stop = {
  key: string;
  inScope: boolean;
  focusVisible: boolean;
  control: string;
  role: string;
  issues: string[];
  paint: PaintRing[];
};

const TAB_LIMIT = 250;
const ARROW_LIMIT = 40;
const REPORT_LIMIT = 32;
const ARROWS: Readonly<Record<string, string>> = {
  menuitem: 'ArrowDown',
  menuitemradio: 'ArrowDown',
  menuitemcheckbox: 'ArrowDown',
  option: 'ArrowDown',
  radio: 'ArrowDown',
  tab: 'ArrowRight',
};

// Playwright serializes this function; its runtime helpers must stay inside it.
async function readStop({ scope, initial }: { scope?: string; initial?: boolean }): Promise<Stop | null> {
  const active = () => {
    const node = document.activeElement;
    return node && node !== document.body && node !== document.documentElement ? node : null;
  };
  const px = (value: string) => parseFloat(value) || 0;
  const describe = (node: Element) => {
    const tag = node.localName;
    const slot = node.getAttribute('data-slot');
    const role = node.getAttribute('role');
    const classes = Array.from(node.classList).slice(0, 2).join('.');
    return `${tag}${slot ? `[data-slot=${slot}]` : ''}${role ? `[role=${role}]` : ''}${classes ? `.${classes}` : ''}`;
  };
  const lineage = (node: Element): Element[] => {
    const ancestors: Element[] = [];
    for (let parent = node.parentElement; parent; parent = parent.parentElement) ancestors.push(parent);
    return ancestors;
  };
  const label = (node: Element) => {
    const labelledBy = node.getAttribute('aria-labelledby')?.split(/\s+/).map((id) => document.getElementById(id)?.textContent).join(' ');
    const text = (node.getAttribute('aria-label') || labelledBy?.trim() || node.getAttribute('title') ||
      node.getAttribute('placeholder') || node.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 60);
    return `${describe(node)}${text ? ` ${JSON.stringify(text)}` : ''}`;
  };
  const keyOf = (node: Element) => [node, ...lineage(node)].map((part) =>
    `${part.localName}:${part.parentElement ? Array.prototype.indexOf.call(part.parentElement.children, part) : 0}`).join('/');
  const isInScope = (node: Element) => !scope || Boolean(node.closest(scope));

  let node = active();
  if (initial && (!node || !isInScope(node) || !node.matches(':focus-visible'))) return null;
  // An out-of-scope stop still participates in cycle detection. Only in-scope
  // stops need to await focus-driven layout, transitions and scroll snapping.
  let stable = 0;
  if (node && isInScope(node)) {
    let start: number | undefined;
    let last = '';
    while (stable < 2) {
      const frame = await new Promise<number>((resolve) => requestAnimationFrame(resolve));
      start ??= frame;
      if (frame - start >= 1200) break;
      node = active();
      if (!node || !isInScope(node)) break;
      const rect = node.getBoundingClientRect();
      const values = [keyOf(node), node.matches(':focus-visible'), rect.left, rect.top, rect.width, rect.height];
      const contexts = [node, ...lineage(node)];
      for (const context of contexts) {
        const css = getComputedStyle(context);
        values.push(context.scrollLeft, context.scrollTop, css.outlineColor, css.outlineWidth, css.outlineOffset,
          css.boxShadow, css.borderColor, css.opacity, css.transform, css.maskImage, context.getAttribute('data-fade') ?? '');
      }
      const busy = contexts.some((context) => context.getAnimations().some((animation) => {
        if (animation.playState !== 'running' && !animation.pending) return false;
        const effect = animation.effect;
        return effect instanceof KeyframeEffect && Number.isFinite(effect.getComputedTiming().endTime) &&
          effect.getKeyframes().some((frame) => Object.keys(frame).some((name) =>
            /^(outline|boxShadow|border|opacity|transform|translate|scale|rotate|clipPath|mask|height|width|inset|top|right|bottom|left)/.test(name)));
      }));
      const snapshot = values.join('|');
      stable = !busy && last === snapshot ? stable + 1 : 0;
      last = snapshot;
    }
  }
  if (!node) return null;
  const focused = node;
  const stop: Stop = {
    key: keyOf(focused), inScope: isInScope(focused), focusVisible: focused.matches(':focus-visible'),
    control: label(focused), role: focused.getAttribute('role') ?? '', issues: [], paint: [],
  };
  if (!stop.inScope) return stop;
  if (stable < 2) {
    stop.issues.push('focus, layout or scroll did not settle');
    return stop;
  }
  if (!stop.focusVisible) return stop;

  const epsilon = 0.5;
  const viewport: Box = {
    left: 0, top: 0, right: document.documentElement.clientWidth, bottom: document.documentElement.clientHeight,
  };
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('focus ring audit could not read CSS colors');
  const colorOf = (value: string): RGBA => {
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = 'transparent';
    context.fillStyle = value;
    context.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
    return [r, g, b, a];
  };
  const length = (value: string, size: number): number => {
    if (value.endsWith('%')) return px(value) * size / 100;
    if (value.endsWith('px') || value === '0') return px(value);
    return NaN;
  };
  const normalizeRadii = (box: Box, radii: Radii): Radii => {
    const [tl, tr, br, bl] = radii;
    const width = Math.max(0, box.right - box.left);
    const height = Math.max(0, box.bottom - box.top);
    const ratio = (edge: number, sum: number) => sum ? edge / sum : 1;
    const factor = Math.min(1, ratio(width, tl[0] + tr[0]), ratio(width, bl[0] + br[0]),
      ratio(height, tl[1] + bl[1]), ratio(height, tr[1] + br[1]));
    return radii.map(([x, y]) => [x * factor, y * factor]);
  };
  const radiiOf = (rect: DOMRectReadOnly, css: CSSStyleDeclaration): Radii => normalizeRadii(rect,
    [css.borderTopLeftRadius, css.borderTopRightRadius, css.borderBottomRightRadius, css.borderBottomLeftRadius].map((value) => {
      const [x, y = x] = value.split(' ');
      return [length(x, rect.width) || 0, length(y, rect.height) || 0];
    }));
  const expand = (rect: Box, distance: number): Box => ({
    left: rect.left - distance, right: rect.right + distance,
    top: rect.top - distance, bottom: rect.bottom + distance,
  });
  const offsetRadii = (box: Box, radii: Radii, distance: number): Radii => normalizeRadii(box,
    radii.map(([x, y]) => x && y ? [Math.max(0, x + distance), Math.max(0, y + distance)] : [0, 0]));
  const corners = (box: Box, radii: Radii) => {
    const [tl, tr, br, bl] = radii;
    return [
      { x: box.left + tl[0], y: box.top + tl[1], rx: tl[0], ry: tl[1], sx: -1, sy: -1 },
      { x: box.right - tr[0], y: box.top + tr[1], rx: tr[0], ry: tr[1], sx: 1, sy: -1 },
      { x: box.right - br[0], y: box.bottom - br[1], rx: br[0], ry: br[1], sx: 1, sy: 1 },
      { x: box.left + bl[0], y: box.bottom - bl[1], rx: bl[0], ry: bl[1], sx: -1, sy: 1 },
    ];
  };
  const rectCut = (box: Box, { x, y }: Point) => Math.max(0, box.left - x, x - box.right, box.top - y, y - box.bottom);
  const roundCut = (box: Box, radii: Radii) => {
    const arcs = corners(box, radii);
    return (point: Point) => {
      const edge = rectCut(box, point);
      if (edge > 0) return edge;
      for (const { x, y, rx, ry, sx, sy } of arcs) {
        if (!rx || !ry || (point.x - x) * sx <= 0 || (point.y - y) * sy <= 0) continue;
        return Math.max(0, (Math.hypot((point.x - x) / rx, (point.y - y) / ry) - 1) * Math.min(rx, ry));
      }
      return 0;
    };
  };
  const perimeter = (box: Box, radii: Radii, step: number, includeCorners: boolean): PaintProbe[] => {
    const output: PaintProbe[] = [];
    const [tl, tr, br, bl] = corners(box, radii);
    const edge = (side: string, start: Point, end: Point, normal: Point) => {
      const count = Math.max(1, Math.min(256, Math.ceil(Math.hypot(end.x - start.x, end.y - start.y) / step)));
      for (let index = 0; index < count; index++) {
        const t = (index + 0.5) / count;
        output.push({ side, x: start.x + (end.x - start.x) * t, y: start.y + (end.y - start.y) * t, normal });
      }
    };
    edge('top', { x: tl.x, y: box.top }, { x: tr.x, y: box.top }, { x: 0, y: -1 });
    edge('right', { x: box.right, y: tr.y }, { x: box.right, y: br.y }, { x: 1, y: 0 });
    edge('bottom', { x: bl.x, y: box.bottom }, { x: br.x, y: box.bottom }, { x: 0, y: 1 });
    edge('left', { x: box.left, y: tl.y }, { x: box.left, y: bl.y }, { x: -1, y: 0 });
    if (includeCorners) {
      [tl, tr, br, bl].forEach(({ x, y, rx, ry, sx, sy }, index) => {
        const side = ['top-left', 'top-right', 'bottom-right', 'bottom-left'][index];
        for (let i = 0; i <= 12; i++) {
          const angle = Math.PI / 2 * i / 12;
          const dx = sx * Math.cos(angle), dy = sy * Math.sin(angle);
          output.push({ side, x: x + rx * dx, y: y + ry * dy, normal: { x: dx, y: dy } });
        }
      });
    }
    return output;
  };

  // Parse the single, axis-aligned alpha gradients used for scroll fades. Use
  // computed stop lengths rather than assuming that the mask's whole box is solid.
  const opaqueMask = (css: CSSStyleDeclaration, box: Box): ((point: Point) => number) | undefined => {
    const mask = (css.maskImage || css.getPropertyValue('-webkit-mask-image')).trim();
    const match = /^linear-gradient\((.*)\)$/.exec(mask);
    if (!match || !['', 'alpha', 'match-source'].includes(css.maskMode) ||
      !['', 'auto', 'auto auto'].includes(css.maskSize) || !['', 'border-box'].includes(css.maskOrigin)) return;
    const args = match[1].split(/,(?![^()]*\))/).map((argument) => argument.trim());
    const direction = args.shift();
    const horizontal = direction === 'to right' || direction === 'to left' || direction === '90deg' || direction === '270deg';
    if (!horizontal && direction !== 'to top' && direction !== 'to bottom' && direction !== '0deg' && direction !== '180deg') return;
    const reverse = direction === 'to top' || direction === 'to left' || direction === '0deg' || direction === '270deg';
    const low = horizontal ? box.left : box.top;
    const high = horizontal ? box.right : box.bottom;
    const size = high - low;
    const stops = args.map((argument, index) => {
      const pieces = /^([\w-]+(?:\([^()]*\))?)(?:\s+(.+))?$/.exec(argument);
      if (!pieces || !CSS.supports('color', pieces[1])) return null;
      const value = pieces[2];
      const calc = value && /^calc\(100% - ([\d.]+px)\)$/.exec(value);
      const at = calc ? size - px(calc[1]) : value ? length(value, size) : index === 0 ? 0 : index === args.length - 1 ? size : NaN;
      if (!Number.isFinite(at)) return null;
      return { at, opaque: colorOf(pieces[1])[3] === 255 };
    });
    if (stops.length < 2 || stops.some((item) => !item)) return;
    const solid: [number, number][] = [];
    let previous = { at: 0, opaque: stops[0]!.opaque };
    for (const item of [...stops, { at: size, opaque: stops[stops.length - 1]!.opaque }]) {
      if (!item) continue;
      const at = Math.max(previous.at, Math.min(size, item.at));
      if (at > previous.at && previous.opaque && item.opaque) solid.push([previous.at, at]);
      previous = { at, opaque: item.opaque };
    }
    return (point) => {
      const coordinate = horizontal ? point.x : point.y;
      const along = reverse ? high - coordinate : coordinate - low;
      const fade = Math.min(size, ...solid.map(([start, end]) => Math.max(start - along, along - end, 0)));
      return Math.max(rectCut(box, point), fade);
    };
  };

  const establishesContainingBlock = (css: CSSStyleDeclaration) =>
    [css.transform, css.translate, css.rotate, css.scale, css.perspective, css.filter, css.backdropFilter]
      .some((value) => value && value !== 'none') || /\b(layout|paint|strict|content)\b/.test(css.contain) ||
    /\b(transform|translate|rotate|scale|perspective|filter|contain)\b/.test(css.willChange);
  const clipping = (host: Element) => {
    const clips: { by: string; cut: (point: Point) => number }[] = [];
    // Out-of-flow children escape overflow between themselves and their
    // containing block. Masks, unlike overflow, affect the entire subtree.
    let overflowAnchor: Element | undefined = host;
    for (const parent of [host, ...lineage(host)]) {
      const css = getComputedStyle(parent);
      const rect = parent.getBoundingClientRect();
      const maskCut = opaqueMask(css, rect);
      if (maskCut) clips.push({ by: `${describe(parent)} mask opaque area`, cut: maskCut });
      if (parent === host || !overflowAnchor) continue;
      const position = getComputedStyle(overflowAnchor).position;
      if (position === 'fixed' && !establishesContainingBlock(css)) continue;
      if (position === 'absolute' && css.position === 'static' && !establishesContainingBlock(css)) continue;
      overflowAnchor = parent;
      if (parent === document.documentElement || parent === document.scrollingElement) continue;
      const paintContainment = /\b(paint|strict|content)\b/.test(css.contain);
      const clipX = paintContainment || css.overflowX !== 'visible';
      const clipY = paintContainment || css.overflowY !== 'visible';
      if (!clipX && !clipY) continue;
      const left = rect.left + parent.clientLeft, top = rect.top + parent.clientTop;
      const inner = { left, top, right: left + parent.clientWidth, bottom: top + parent.clientHeight };
      const margin = paintContainment || css.overflowX === 'clip' || css.overflowY === 'clip' ? px(css.overflowClipMargin) : 0;
      const box = expand(inner, margin);
      const radii: Radii = radiiOf(rect, css).map(([x, y], i) => [
        Math.max(0, x - px(i === 0 || i === 3 ? css.borderLeftWidth : css.borderRightWidth)),
        Math.max(0, y - px(i < 2 ? css.borderTopWidth : css.borderBottomWidth)),
      ]);
      const cut = clipX && clipY
        ? roundCut(box, offsetRadii(box, radii, margin))
        : (point: Point) => rectCut({
          left: clipX ? box.left : -Infinity, right: clipX ? box.right : Infinity,
          top: clipY ? box.top : -Infinity, bottom: clipY ? box.bottom : Infinity,
        }, point);
      clips.push({ by: `${describe(parent)} ${paintContainment ? 'paint containment' : `overflow ${css.overflowX}/${css.overflowY}`}`, cut });
    }
    // The document scroller is browser-owned; only element clips count.
    return clips;
  };

  const related = (a: Element, b: Element) => a === b || a.contains(b) || b.contains(a);
  // The paint stack at a probe, above the first element related to the ring.
  // Only a layer that visibly paints counts as a cover; transparent hit areas
  // and neighbouring rows are not. elementsFromPoint cannot see
  // pointer-events: none layers; those surface only as unpainted pixels
  // together with a visible hit-testable cover.
  const coverAt = (point: Point, host: Element): string | undefined => {
    const stack = document.elementsFromPoint(point.x, point.y);
    let end = stack.findIndex((item) => related(item, host) || related(item, focused));
    if (end < 0) end = Math.min(1, stack.length);
    for (const item of stack.slice(0, end)) {
      if (item === document.documentElement || item === document.body || related(item, host) || related(item, focused)) continue;
      const look = getComputedStyle(item);
      const paints = colorOf(look.backgroundColor)[3] > 0 || look.backgroundImage !== 'none' ||
        (px(look.borderTopWidth) > 0 && look.borderTopStyle !== 'none' && colorOf(look.borderTopColor)[3] > 0) ||
        /^(img|video|canvas|svg|picture)$/i.test(item.localName) || item.getAttribute('role') === 'dialog';
      if (paints) return describe(item);
    }
    return undefined;
  };

  for (const host of [focused, ...lineage(focused), ...Array.from(focused.querySelectorAll('*'))]) {
    // An ancestor's :focus-within trim is not the keyboard ring of this stop.
    if (host !== focused && !host.matches(':focus-visible')) continue;
    const css = getComputedStyle(host);
    if (css.visibility !== 'visible') continue;
    const rect = host.getBoundingClientRect();
    if (!rect.width || !rect.height) continue;
    const radii = radiiOf(rect, css);
    const strokes: Stroke[] = [];
    const outlineWidth = px(css.outlineWidth);
    if (outlineWidth > 0 && css.outlineStyle !== 'none' && css.outlineStyle !== 'hidden') {
      strokes.push({ kind: 'outline', box: rect, radii, width: outlineWidth,
        outerOffset: px(css.outlineOffset) + outlineWidth, color: colorOf(css.outlineColor), solid: css.outlineStyle === 'solid' });
    }

    const border = [css.borderTopWidth, css.borderRightWidth, css.borderBottomWidth, css.borderLeftWidth].map(px);
    if (css.boxShadow !== 'none') {
      for (const layer of css.boxShadow.split(/,(?![^()]*\))/)) {
        const parts: string[] = layer.match(/[\w-]+\([^()]*\)|\S+/g) ?? [];
        const lengths = parts.filter((part) => /^-?(?:\d*\.)?\d+px$/.test(part)).map(px);
        const [x, y, blur, spread] = lengths;
        const color = parts.find((part) => CSS.supports('color', part));
        // A zero-offset, unblurred spread is a stroke; exclude decorative shadows.
        if (lengths.length !== 4 || x || y || blur || spread <= 0 || !color) continue;
        const inset = parts.includes('inset');
        const box = inset ? {
          left: rect.left + border[3], right: rect.right - border[1],
          top: rect.top + border[0], bottom: rect.bottom - border[2],
        } : rect;
        const shadowRadii: Radii = inset ? radii.map(([rx, ry], corner) =>
          [Math.max(0, rx - border[(corner + 3) % 4]), Math.max(0, ry - border[corner])]) : radii;
        strokes.push({ kind: 'box-shadow', box, radii: shadowRadii, width: spread,
          outerOffset: inset ? 0 : spread, color: colorOf(color), solid: true });
      }
    }
    // Only the ring role identifies a border ring; ordinary component trim
    // should not turn into a ring merely because the component has focus.
    if (css.borderStyle === 'solid' && border[0] > 0 && border.every((width) => width === border[0])) {
      const color = colorOf(css.borderColor);
      const ringColor = colorOf(css.getPropertyValue('--ring').trim());
      if (ringColor[3] && ringColor.every((channel, index) => channel === color[index])) {
        strokes.push({ kind: 'border', box: rect, radii, width: border[0], outerOffset: 0, color, solid: true });
      }
    }
    if (!strokes.some(({ color }) => color[3] > 0)) continue;
    const clips = clipping(host);
    const name = describe(host);
    const invisible = [host, ...lineage(host)].some((part) => Number(getComputedStyle(part).opacity) === 0);
    for (const { kind, box, radii: strokeRadii, width, outerOffset, color: [r, g, b, alpha], solid } of strokes) {
      if (alpha === 0) continue;
      const outer = expand(box, outerOffset);
      const points = perimeter(outer, offsetRadii(outer, strokeRadii, outerOffset), 4, true);
      const ring = `${name} (${width}px ${kind}, outer offset ${outerOffset}px)`;
      for (const { by, cut } of clips) {
        const sides = new Map<string, number>();
        for (const point of points) {
          const depth = cut(point);
          if (depth > epsilon) sides.set(point.side, Math.max(sides.get(point.side) ?? 0, depth));
        }
        if (sides.size) {
          const where = [...sides].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([side, depth]) => `${side} ${depth.toFixed(1)}px`).join(', ');
          stop.issues.push(`${ring} clipped by ${by}: ${where}`);
        }
      }
      if (invisible) {
        stop.issues.push(`${ring} is invisible under opacity: 0`);
        continue;
      }
      // Native, translucent and patterned strokes have no predictable
      // reference color after browser painting and compositing.
      if (!solid || alpha !== 255) continue;
      const middleOffset = outerOffset - width / 2;
      const middle = expand(box, middleOffset);
      const probes = perimeter(middle, offsetRadii(middle, strokeRadii, middleOffset), 5, false)
        .filter((point) => point.x >= 0 && point.y >= 0 && point.x < viewport.right && point.y < viewport.bottom &&
          clips.every(({ cut }) => cut(point) <= epsilon));
      for (const probe of probes) probe.cover = coverAt(probe, host);
      if (probes.length) stop.paint.push({ host: ring, color: [r, g, b], width, probes });
    }
  }
  // This audit checks existing rings, not whether every focus stop has one.
  return stop;
}

// Read actual paint rather than treating hit targets as paint. This includes
// covers with pointer-events: none and ignores transparent hit-area overlays.
async function missingPaint(page: Page, rings: PaintRing[]): Promise<string[]> {
  const viewport = page.viewportSize() ?? await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  let left = viewport.width, top = viewport.height, right = 0, bottom = 0;
  for (const { probes } of rings) {
    for (const { x, y } of probes) {
      left = Math.min(left, Math.floor(x) - 2);
      top = Math.min(top, Math.floor(y) - 2);
      right = Math.max(right, Math.ceil(x) + 2);
      bottom = Math.max(bottom, Math.ceil(y) + 2);
    }
  }
  const x = Math.max(0, left), y = Math.max(0, top);
  const clip = { x, y, width: Math.min(viewport.width, right) - x, height: Math.min(viewport.height, bottom) - y };
  const png = await page.screenshot({ clip, scale: 'css', animations: 'allow', caret: 'initial', timeout: 5000 });
  return page.evaluate(async ({ encoded, clip, rings }) => {
    const data = Uint8Array.from(atob(encoded), (char) => char.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([data], { type: 'image/png' }));
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('focus ring audit could not read browser paint');
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const result: string[] = [];
    for (const { host, probes, color, width } of rings) {
      const visible = ({ x, y, normal }: PaintProbe) => {
        const distance = Math.min(0.75, width / 2);
        return [0, -distance, distance].some((offset) => {
          const column = Math.floor(x - clip.x + offset * normal.x);
          const row = Math.floor(y - clip.y + offset * normal.y);
          if (row < 0 || column < 0 || row >= canvas.height || column >= canvas.width) return false;
          const p = 4 * (row * canvas.width + column);
          return Math.hypot(pixels[p] - color[0], pixels[p + 1] - color[1], pixels[p + 2] - color[2]) <= 24;
        });
      };
      // A side counts only when nearly all probes lack the stroke and a
      // visibly painted, unrelated layer sits on top of them.
      for (const side of ['top', 'right', 'bottom', 'left']) {
        const edge = probes.filter((probe) => probe.side === side);
        const unpainted = edge.filter((probe) => !visible(probe));
        const cover = unpainted.find((probe) => probe.cover);
        if (edge.length >= 3 && unpainted.length / edge.length >= 0.9 && cover) {
          result.push(`${host} ${side} stroke unpainted in ${unpainted.length}/${edge.length} probes, covered by ${cover.cover} near (${Math.round(cover.x)}, ${Math.round(cover.y)})`);
        }
      }
    }
    return result;
  }, { encoded: png.toString('base64'), clip, rings });
}

/** Audit the current document state via real keyboard input. Arrows are opt-in
 * because roving widgets may change their selection as well as their focus. */
export async function auditFocusRings(
  page: Page,
  findings: FocusFinding[],
  state: string,
  options: { arrows?: boolean } & ({ scope?: string; popup?: false } | { scope: string; popup: true }) = {},
): Promise<void> {
  const { scope, arrows } = options;
  const popup = options.popup ? page.locator(options.scope).filter({ visible: true }).first() : undefined;
  const seenTabs = new Set<string>();
  const inspected = new Set<string>();
  const report: FocusFinding[] = [];
  let omitted = 0;
  let hasFocusVisibleStop = false;
  const record = (control: string, issue: string) => {
    if (report.length < REPORT_LIMIT) report.push({ state, control, issue });
    else omitted++;
  };
  const visit = async (stop: Stop): Promise<void> => {
    if (!stop.inScope || inspected.has(stop.key)) return;
    inspected.add(stop.key);
    hasFocusVisibleStop ||= stop.focusVisible;
    for (const issue of stop.issues) record(stop.control, issue);
    if (stop.paint.length) {
      for (const issue of await missingPaint(page, stop.paint)) record(stop.control, issue);
    }
  };
  const visitWithArrows = async (stop: Stop): Promise<void> => {
    if (!stop.inScope || inspected.has(stop.key)) return;
    await visit(stop);
    const arrow = arrows && Object.hasOwn(ARROWS, stop.role) ? ARROWS[stop.role] : undefined;
    if (!arrow) return;
    let current = stop.key;
    const reverse = arrow === 'ArrowDown' ? 'ArrowUp' : 'ArrowLeft';
    // Start in either the middle or the edge of a roving group. A wrap
    // covers the entire cycle; at a hard end, walk back the other way.
    for (const direction of [arrow, reverse]) {
      const seen = new Set([current]);
      let reachedEnd = false;
      for (let step = 0; step < ARROW_LIMIT; step++) {
        await page.keyboard.press(direction);
        const next = await page.evaluate(readStop, { scope });
        if (!next?.inScope) return;
        if (next.key === current) {
          reachedEnd = true;
          break;
        }
        if (seen.has(next.key)) return;
        seen.add(next.key);
        current = next.key;
        await visit(next);
      }
      if (!reachedEnd) {
        record(stop.control, `${direction} traversal did not finish within ${ARROW_LIMIT} presses`);
        return;
      }
    }
  };

  // Some roving widgets focus the container before an arrow enters its rows.
  if (arrows) {
    let initial = await page.evaluate(readStop, { scope, initial: true });
    if (initial?.focusVisible && (initial.role === 'menu' || initial.role === 'listbox')) {
      await page.keyboard.press('ArrowDown');
      initial = await page.evaluate(readStop, { scope, initial: true });
    }
    if (initial?.focusVisible && Object.hasOwn(ARROWS, initial.role)) await visitWithArrows(initial);
  }
  let empty = 0;
  let finished = false;
  for (let index = 0; index < TAB_LIMIT; index++) {
    await page.keyboard.press('Tab');
    const stop = await page.evaluate(readStop, { scope });
    if (!stop) {
      // A single stop on the document can be the browser's wrap boundary.
      if (++empty < 2) continue;
      // Only a confirmed popup dismissal excuses losing document focus.
      if ((popup || seenTabs.size) && (popup === undefined || await popup.isVisible())) {
        record('document', 'Tab traversal lost document focus before finding a cycle');
      }
      finished = true;
      break;
    }
    empty = 0;
    if (seenTabs.has(stop.key)) {
      finished = true;
      break;
    }
    seenTabs.add(stop.key);
    await visitWithArrows(stop);
  }
  const traversalFindings: FocusFinding[] = [];
  if (!finished) traversalFindings.push({ state, control: scope ?? 'document', issue: `Tab traversal did not finish within ${TAB_LIMIT} presses` });
  if (!inspected.size) traversalFindings.push({ state, control: scope ?? 'document', issue: 'Keyboard traversal found no focus stops in scope' });
  else if (!hasFocusVisibleStop) traversalFindings.push({ state, control: scope ?? 'document', issue: 'No in-scope keyboard focus stop matched :focus-visible' });
  findings.push(...traversalFindings, ...report);
  if (omitted) findings.push({ state, control: scope ?? 'document', issue: `${omitted} additional findings omitted` });
}

export function assertFocusRings(findings: FocusFinding[]): void {
  if (!findings.length) return;
  const lines = findings.slice(0, REPORT_LIMIT).map(({ state, control, issue }) => `- [${state}] ${control}: ${issue}`);
  if (findings.length > lines.length) lines.push(`- ${findings.length - lines.length} more findings`);
  throw new Error(`Keyboard focus ring audit failed:\n${lines.join('\n')}`);
}
