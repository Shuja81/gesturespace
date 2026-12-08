// Touchless Viewer: drawing, loading and exporting. The decisions live in viewer-core.js.
import { ViewerCore } from './viewer-core.js';

const MAX_FILES = 40, MAX_BYTES = 25e6;

export class ViewerView {
  constructor(canvas, screenOf, on) {
    this.canvas = canvas;
    this.core = new ViewerCore(screenOf, on);
    this.dpr = 1;
  }
  resize() {
    const r = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.max(1, Math.round(r.width * this.dpr));
    this.canvas.height = Math.max(1, Math.round(r.height * this.dpr));
    this.core.setSize(r.width, r.height);
  }

  /** Accepts a list of Files. Returns how many pictures were added. */
  async loadFiles(files) {
    let added = 0;
    for (const file of [...files].slice(0, MAX_FILES)) {
      if (!/^image\/(png|jpe?g|webp|gif|bmp|svg\+xml)$/.test(file.type) || file.size > MAX_BYTES || this.core.images.length >= MAX_FILES) continue;
      const url = URL.createObjectURL(file);
      try {
        const el = new Image(); el.src = url; await el.decode();
        this.core.addImage({ name: file.name.slice(0, 60), w: el.naturalWidth || 1000, h: el.naturalHeight || 1000, el, url });
        added++;
      } catch { URL.revokeObjectURL(url); }
    }
    return added;
  }
  async loadCanvas(cv, name) {
    const el = new Image(); el.src = cv.toDataURL('image/png'); await el.decode();
    this.core.addImage({ name, w: cv.width, h: cv.height, el });
  }

  /** A floor plan with a scale bar, so measuring can be tried without any file. */
  async addSample() {
    const w = 1600, h = 1000, c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d');
    g.fillStyle = '#f4f1ea'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#d9d3c4'; g.lineWidth = 1;
    for (let x = 0; x <= w; x += 50) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
    for (let y = 0; y <= h; y += 50) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
    g.strokeStyle = '#2a3350'; g.lineWidth = 8; g.strokeRect(150, 120, 1300, 700);
    g.lineWidth = 6; for (const [x1, y1, x2, y2] of [[700, 120, 700, 560], [150, 560, 1100, 560], [1100, 560, 1100, 820], [700, 340, 1100, 340]]) { g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); }
    g.fillStyle = '#2a3350'; g.font = '600 34px system-ui, sans-serif';
    [['Kitchen', 300, 240], ['Living room', 840, 240], ['Bedroom', 300, 700], ['Bath', 1180, 700], ['Hall', 850, 470]].forEach(([t, x, y]) => g.fillText(t, x, y));
    g.font = '28px system-ui, sans-serif'; g.fillText('Sample plan. Try Measure, then set the scale bar below to 4 m.', 150, 70);
    g.lineWidth = 6; g.strokeStyle = '#c0392b'; g.beginPath(); g.moveTo(150, 910); g.lineTo(550, 910); g.moveTo(150, 895); g.lineTo(150, 925); g.moveTo(550, 895); g.lineTo(550, 925); g.stroke();
    g.fillStyle = '#c0392b'; g.fillText('scale bar: 4 m', 200, 960);
    await this.loadCanvas(c, 'Sample plan');
  }

  render() {
    const cv = this.canvas, g = cv.getContext('2d'), core = this.core, im = core.img;
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height);
    if (!im) return;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const v = core.view;
    g.save();
    g.translate(core.size.w / 2 + v.tx, core.size.h / 2 + v.ty); g.rotate(v.rot); g.scale(v.zoom * (v.flipX ?? 1), v.zoom * (v.flipY ?? 1)); g.translate(-im.w / 2, -im.h / 2);
    g.shadowColor = 'rgba(0,0,0,.45)'; g.shadowBlur = 30 / v.zoom;
    g.drawImage(im.el, 0, 0, im.w, im.h);
    g.shadowBlur = 0;
    this.drawMarks(g, im, 1);
    g.restore();
    // measurement labels stay upright and a constant size
    for (const m of im.measures) {
      const a = core.toScreen(...m.a), b = core.toScreen(...m.b), label = core.measureLabel(m);
      g.font = '600 14px system-ui, sans-serif';
      const tw = g.measureText(label).width, cx = (a[0] + b[0]) / 2, cy = (a[1] + b[1]) / 2;
      g.fillStyle = 'rgba(24,28,34,.90)'; g.beginPath(); g.roundRect(cx - tw / 2 - 8, cy - 26, tw + 16, 24, 12); g.fill();
      g.fillStyle = '#EAEFF5'; g.fillText(label, cx - tw / 2, cy - 9);
    }
  }

  drawMarks(g, im, unit) {
    g.lineCap = 'round'; g.lineJoin = 'round';
    for (const s of im.strokes) {
      g.strokeStyle = s.color; g.lineWidth = s.width * unit; g.beginPath();
      s.pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke();
    }
    for (const m of im.measures) {
      const t = (this.core.view.zoom > 0 ? 1 / this.core.view.zoom : 1) * unit;
      g.strokeStyle = '#6BCB9E'; g.lineWidth = 3 * t; g.beginPath(); g.moveTo(...m.a); g.lineTo(...m.b); g.stroke();
      g.fillStyle = '#6BCB9E'; for (const p of [m.a, m.b]) { g.beginPath(); g.arc(p[0], p[1], 5 * t, 0, 7); g.fill(); }
    }
  }

  /** The picture with its marks at full resolution, as a PNG data URL. */
  exportPng() {
    const im = this.core.img; if (!im) return null;
    const cv = document.createElement('canvas'); cv.width = im.w; cv.height = im.h;
    const g = cv.getContext('2d'); g.drawImage(im.el, 0, 0, im.w, im.h);
    const px = Math.max(1, im.w / 1400);  // keep marks readable on large pictures
    g.lineCap = 'round'; g.lineJoin = 'round';
    for (const s of im.strokes) { g.strokeStyle = s.color; g.lineWidth = s.width; g.beginPath(); s.pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); }
    for (const m of im.measures) {
      g.strokeStyle = '#2D9D6F'; g.lineWidth = 3 * px; g.beginPath(); g.moveTo(...m.a); g.lineTo(...m.b); g.stroke();
      const label = this.core.measureLabel(m); g.font = `600 ${16 * px}px system-ui, sans-serif`;
      const tw = g.measureText(label).width, cx = (m.a[0] + m.b[0]) / 2, cy = (m.a[1] + m.b[1]) / 2;
      g.fillStyle = 'rgba(24,28,34,.90)'; g.beginPath(); g.roundRect(cx - tw / 2 - 8 * px, cy - 30 * px, tw + 16 * px, 26 * px, 12 * px); g.fill();
      g.fillStyle = '#EAEFF5'; g.fillText(label, cx - tw / 2, cy - 10 * px);
    }
    return cv.toDataURL('image/png');
  }
}
