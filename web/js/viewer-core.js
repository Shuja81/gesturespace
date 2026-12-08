// Touchless Viewer logic: pan, zoom, rotate, page through pictures, draw and measure. No DOM, unit-tested.
// Real-world use: hands that are wet, gloved, floury or greasy (kitchens, workshops, labs, clean rooms),
// presenting from a distance, and marking up plans or photos without touching a screen.

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const wrapUnit = (v) => { while (v > 1) v -= 2; while (v < -1) v += 2; return v; };

export const VIEWER_TUNE = { minZoom: 0.05, maxZoom: 40, rotateDead: 0.35, rotateGain: 1.0, pageHold: 0.6, fitHold: 0.8, strokeStep: 1.5, minMeasure: 4 };
export const PEN_COLOURS = ['#E26D78', '#E09F5A', '#6BCB9E', '#4EA8DE', '#EAEFF5'];

export class ViewerCore {
  /** screenOf(cursor) converts a window-normalised cursor to canvas pixels. */
  constructor(screenOf = (c) => [c[0] * 800, c[1] * 600], on = () => {}) {
    Object.assign(this, { screenOf, on });
    this.images = []; this.index = -1;
    this.tool = 'pan'; this.color = PEN_COLOURS[0]; this.penWidth = 4;
    this.size = { w: 800, h: 600 };
    this.view = { zoom: 1, rot: 0, tx: 0, ty: 0, flipX: 1, flipY: 1 };
    this.drag = null; this.prevPinch = false; this.hold = { next: 0, prev: 0, fit: 0 }; this.cool = 0;
  }
  get img() { return this.images[this.index] || null; }
  setSize(w, h) { this.size = { w, h }; if (this.img && !this.userView) this.fit(); }

  // ----- pictures
  addImage(meta) {
    this.images.push({ ...meta, strokes: [], measures: [], scale: null });
    this.index = this.images.length - 1; this.userView = false; this.fit();
    return this.index;
  }
  go(i) { if (!this.images.length) return; this.index = (i + this.images.length) % this.images.length; this.userView = false; this.drag = null; this.fit(); this.on('page', this.index); }
  next() { this.go(this.index + 1); } prev() { this.go(this.index - 1); }
  removeCurrent() { if (!this.img) return; this.images.splice(this.index, 1); this.index = Math.min(this.index, this.images.length - 1); this.userView = false; if (this.img) this.fit(); }

  // ----- view maths: screen = centre + pan + zoom * R(rot) * (p - imageCentre)
  fit(margin = 0.92) {
    const im = this.img; if (!im) return;
    const c = Math.abs(Math.cos(this.view.rot)), s = Math.abs(Math.sin(this.view.rot));
    const bw = im.w * c + im.h * s, bh = im.w * s + im.h * c;
    this.view.zoom = clamp(Math.min(this.size.w / bw, this.size.h / bh) * margin, VIEWER_TUNE.minZoom, VIEWER_TUNE.maxZoom);
    this.view.tx = this.view.ty = 0; this.userView = false;
  }
  resetRotation() { this.view.rot = 0; this.fit(); }
  toScreen(ix, iy) {
    const im = this.img, v = this.view, c = Math.cos(v.rot), s = Math.sin(v.rot);
    const x = (ix - im.w / 2) * v.zoom * (v.flipX ?? 1), y = (iy - im.h / 2) * v.zoom * (v.flipY ?? 1);
    return [this.size.w / 2 + v.tx + x * c - y * s, this.size.h / 2 + v.ty + x * s + y * c];
  }
  toImage(sx, sy) {
    const im = this.img, v = this.view, c = Math.cos(-v.rot), s = Math.sin(-v.rot);
    const x = sx - this.size.w / 2 - v.tx, y = sy - this.size.h / 2 - v.ty;
    return [((x * c - y * s) / v.zoom) * (v.flipX ?? 1) + im.w / 2, ((x * s + y * c) / v.zoom) * (v.flipY ?? 1) + im.h / 2];
  }
  /** Zoom by a factor while keeping the picture point under (sx, sy) in place. */
  zoomAt(factor, sx, sy) {
    if (!this.img || !(factor > 0)) return;
    const before = this.toImage(sx, sy);
    this.view.zoom = clamp(this.view.zoom * factor, VIEWER_TUNE.minZoom, VIEWER_TUNE.maxZoom);
    const after = this.toScreen(before[0], before[1]);
    this.view.tx += sx - after[0]; this.view.ty += sy - after[1]; this.userView = true;
  }
  /** Mirror the picture left-right ('x') or top-bottom ('y'). Marks stay attached to the picture. */
  flip(axis) { const k = axis === 'y' ? 'flipY' : 'flipX'; this.view[k] = -(this.view[k] ?? 1); this.userView = true; }
  rotateBy(rad) { this.view.rot += rad; this.userView = true; }

  // ----- marks
  undoMark() {
    const im = this.img; if (!im) return false;
    if (im.strokes.length >= 0 && im.order?.length) {
      const k = im.order.pop(); (k === 's' ? im.strokes : im.measures).pop(); return true;
    }
    return false;
  }
  clearMarks() { const im = this.img; if (im) { im.strokes = []; im.measures = []; im.order = []; } }
  pushMark(kind, item) { const im = this.img; (kind === 's' ? im.strokes : im.measures).push(item); (im.order ??= []).push(kind); }
  /** Make the last measured line a known real length, so every measurement reads in real units. */
  setScale(realLength, unit) {
    const im = this.img, m = im?.measures.at(-1);
    if (!m || !(realLength > 0)) return false;
    const px = Math.hypot(m.b[0] - m.a[0], m.b[1] - m.a[1]);
    if (px < VIEWER_TUNE.minMeasure) return false;
    im.scale = { perPx: realLength / px, unit: String(unit || '').slice(0, 8) };
    return true;
  }
  measureLabel(m) {
    const px = Math.hypot(m.b[0] - m.a[0], m.b[1] - m.a[1]), sc = this.img?.scale;
    return sc ? `${(px * sc.perPx).toFixed(px * sc.perPx < 10 ? 2 : 1)} ${sc.unit}` : `${Math.round(px)} px`;
  }

  setTool(t) { if (['pan', 'pen', 'measure'].includes(t) && t !== this.tool) { this.endDrag(); this.tool = t; } }

  // ----- input
  update(f, dt) {
    dt = clamp(dt, 0, 0.1);
    this.cool = Math.max(0, this.cool - dt);
    if (!f.present || !this.img) { this.endDrag(); this.prevPinch = false; this.zeroHolds(); return; }
    const [sx, sy] = this.screenOf(f.cursor);

    if (f.overUI) { this.endDrag(); this.prevPinch = f.pinch; this.zeroHolds(); return; }
    if (!f.mouse) this.holds(f, dt);

    const two = f.hasTwo && f.secondPinch && f.twoDist > 0.02;
    if (two) {  // two hands pinching: zoom about the first hand
      if (!this.drag || this.drag.kind !== 'zoom') { this.endDrag(); this.drag = { kind: 'zoom', base: f.twoDist, zoom0: this.view.zoom }; }
      this.zoomAt((this.drag.zoom0 * f.twoDist / this.drag.base) / this.view.zoom, sx, sy);
      this.prevPinch = f.pinch; return;
    }
    if (this.drag?.kind === 'zoom') this.endDrag();

    const rise = f.pinch && !this.prevPinch;
    this.prevPinch = f.pinch;
    if (!f.pinch) { this.endDrag(); return; }

    if (this.tool === 'pan') {
      if (rise || this.drag?.kind !== 'pan') { this.endDrag(); this.drag = { kind: 'pan', last: [sx, sy], rot0: f.rotation, rotStart: this.view.rot }; }
      this.view.tx += sx - this.drag.last[0]; this.view.ty += sy - this.drag.last[1]; this.drag.last = [sx, sy];
      const twist = wrapUnit(f.rotation - this.drag.rot0) * Math.PI;
      const mag = Math.max(0, Math.abs(twist) - VIEWER_TUNE.rotateDead);
      if (mag > 0) this.view.rot = this.drag.rotStart + Math.sign(twist) * mag * VIEWER_TUNE.rotateGain;
      this.userView = true;
    } else if (this.tool === 'pen') {
      const p = this.toImage(sx, sy);
      if (rise || this.drag?.kind !== 'pen') { this.endDrag(); this.drag = { kind: 'pen', stroke: { color: this.color, width: this.penWidth / this.view.zoom, pts: [p] }, lastS: [sx, sy] }; this.pushMark('s', this.drag.stroke); }
      else if (Math.hypot(sx - this.drag.lastS[0], sy - this.drag.lastS[1]) >= VIEWER_TUNE.strokeStep) { this.drag.stroke.pts.push(p); this.drag.lastS = [sx, sy]; }
    } else if (this.tool === 'measure') {
      const p = this.toImage(sx, sy);
      if (rise || this.drag?.kind !== 'measure') { this.endDrag(); this.drag = { kind: 'measure', m: { a: p, b: p } }; this.pushMark('m', this.drag.m); }
      else this.drag.m.b = p;
    }
  }
  endDrag() {
    const d = this.drag; this.drag = null;
    const im = this.img; if (!d || !im) return;
    if (d.kind === 'measure') {  // a stray tap is not a measurement
      if (Math.hypot(d.m.b[0] - d.m.a[0], d.m.b[1] - d.m.a[1]) * this.view.zoom < VIEWER_TUNE.minMeasure) { const i = im.measures.indexOf(d.m); if (i >= 0) { im.measures.splice(i, 1); im.order.pop(); } }
      else this.on('measured', d.m);
    } else if (d.kind === 'pen' && d.stroke.pts.length < 2) d.stroke.pts.push([d.stroke.pts[0][0] + 0.01, d.stroke.pts[0][1]]);  // a tap is a dot
  }
  zeroHolds() { this.hold = { next: 0, prev: 0, fit: 0 }; }
  holds(f, dt) {
    const h = this.hold, ok = this.cool <= 0 && !f.pinch;
    h.next = ok && f.gesture === 'THUMBS_UP' ? h.next + dt : 0;
    h.prev = ok && f.gesture === 'VICTORY' ? h.prev + dt : 0;
    h.fit = ok && f.gesture === 'FIST' ? h.fit + dt : 0;
    if (h.next >= VIEWER_TUNE.pageHold) { this.zeroHolds(); this.cool = 1; this.next(); }
    else if (h.prev >= VIEWER_TUNE.pageHold) { this.zeroHolds(); this.cool = 1; this.prev(); }
    else if (h.fit >= VIEWER_TUNE.fitHold) { this.zeroHolds(); this.cool = 1; this.view.rot = 0; this.fit(); this.on('fit'); }
  }
  /** What the coach bar should say. */
  hint() {
    if (!this.img) return { icon: 'box', text: 'Open some pictures to view them hands-free' };
    if (this.drag?.kind === 'zoom') return { icon: 'pinch', text: 'Zooming with two hands' };
    const t = { pan: ['drag', 'Pinch and move to pan. Two hands to zoom. Twist to rotate'], pen: ['pinch', 'Pinch and move to draw'], measure: ['pointer', 'Pinch, move and let go to measure a distance'] }[this.tool];
    return { icon: t[0], text: t[1] };
  }
}
