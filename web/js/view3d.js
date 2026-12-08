// The 3D view: three.js renderer, orbit camera, meshes for the scene model. Geometry only, no app logic.
import * as THREE from 'three';
import { HALF, composeMatrix } from './model.js';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

function geometryFor(shape) {
  switch (shape) {
    case 'cube': return new THREE.BoxGeometry(1.4, 1.4, 1.4);
    case 'sphere': return new THREE.SphereGeometry(0.8, 48, 32);
    case 'pyramid': { const g = new THREE.ConeGeometry(0.85 * Math.SQRT2, 1.4, 4); g.rotateY(Math.PI / 4); return g; }
    case 'torus': return new THREE.TorusGeometry(0.7, 0.3, 28, 64).rotateX(Math.PI / 2);
    case 'cylinder': return new THREE.CylinderGeometry(0.6, 0.6, 1.4, 48);
    case 'cone': return new THREE.ConeGeometry(0.75, 1.4, 48);
    default: return new THREE.BoxGeometry(1.4, 1.4, 1.4);
  }
}

export class View3D {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setClearColor(0x000000, 0);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(45, 1.6, 0.1, 120);
    this.cam = { yaw: 0, pitch: 0.56, dist: 12.5, target: new THREE.Vector3(0, 0.7, 0) };
    this.rect = { left: 0, top: 0, width: 1, height: 1 };
    this.meshes = new Map();       // id -> { group, body, outline, key }
    this.models = new Map();       // key -> THREE.Object3D (imported models)
    this.geoms = new Map();
    this.raycaster = new THREE.Raycaster();
    this.time = 0;

    this.scene.add(new THREE.HemisphereLight(0xDDE6F0, 0x222831, 0.95));
    const sun = new THREE.DirectionalLight(0xF8FAFC, 1.75);
    sun.position.set(-5, 11, 6);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -12, right: 12, top: 12, bottom: -12, near: 1, far: 40 });
    sun.shadow.radius = 5; sun.shadow.bias = -0.0004;
    this.scene.add(sun);

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(80, 80).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ color: 0x0B0E12, opacity: 0.44 }));
    floor.receiveShadow = true;
    this.scene.add(floor);
    const grid = new THREE.GridHelper(40, 40, 0x3A4554, 0x252C36);
    grid.material.transparent = true; grid.material.opacity = 0.52; grid.position.y = 0.002;
    this.scene.add(grid);
    const edge = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([[-7.6, -5.6], [7.6, -5.6], [7.6, 5.6], [-7.6, 5.6]].map(([x, z]) => new THREE.Vector3(x, 0.01, z))),
      new THREE.LineBasicMaterial({ color: 0x4EA8DE, transparent: true, opacity: 0.45 }));
    this.scene.add(edge);

    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.78, 1.0, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x6BCB9E, side: THREE.DoubleSide, transparent: true, opacity: 0.92 }));
    this.ring.position.y = 0.03; this.ring.visible = false;
    this.scene.add(this.ring);
    this.updateCamera();
  }

  resize() {
    const r = this.canvas.getBoundingClientRect();
    this.rect = { left: r.left, top: r.top, width: Math.max(1, r.width), height: Math.max(1, r.height) };
    this.renderer.setSize(r.width, r.height, false);
    this.camera.aspect = r.width / Math.max(1, r.height);
    this.camera.updateProjectionMatrix();
    if (!this.userZoomed) { this.cam.dist = this.fitDist(); this.updateCamera(); }  // keep the whole workspace in view on narrow windows
  }
  fitDist() { return clamp(12.5 * Math.max(1, 1.6 / this.camera.aspect), 8, 28); }
  updateCamera() {
    const { yaw, pitch, dist, target } = this.cam;
    this.camera.position.set(target.x + dist * Math.cos(pitch) * Math.sin(yaw), target.y + dist * Math.sin(pitch), target.z + dist * Math.cos(pitch) * Math.cos(yaw));
    this.camera.lookAt(target);
    this.camera.updateMatrixWorld();
  }
  orbit(dx, dy) { this.cam.yaw += dx; this.cam.pitch = clamp(this.cam.pitch + dy, 0.08, 1.45); this.updateCamera(); }
  zoom(f, absolute = false) {
    this.userZoomed = true;
    if (absolute) this.cam.dist = clamp((this._zoomBase ??= this.cam.dist) * f, 4, 30);
    else { this._zoomBase = null; this.cam.dist = clamp(this.cam.dist * f, 4, 30); }
    this.updateCamera();
  }
  endZoom() { this._zoomBase = null; }
  resetCamera() { this.userZoomed = false; Object.assign(this.cam, { yaw: 0, pitch: 0.56, dist: this.fitDist() }); this.updateCamera(); }

  /** Cursor in window-normalised 0..1 coordinates -> a ray in world space. */
  ray(c) {
    const nx = ((c[0] * window.innerWidth - this.rect.left) / this.rect.width) * 2 - 1;
    const ny = -(((c[1] * window.innerHeight - this.rect.top) / this.rect.height) * 2 - 1);
    this.raycaster.setFromCamera({ x: nx, y: ny }, this.camera);
    const { origin, direction } = this.raycaster.ray;
    return { origin: [origin.x, origin.y, origin.z], dir: [direction.x, direction.y, direction.z] };
  }
  floorHit(c, y) {
    const r = this.ray(c);
    if (Math.abs(r.dir[1]) < 1e-5) return null;
    const t = (y - r.origin[1]) / r.dir[1];
    return t > 0 ? [r.origin[0] + r.dir[0] * t, r.origin[2] + r.dir[2] * t] : null;
  }
  /** World point on the floor -> window-normalised cursor (used by the demo and tests). */
  project(x, y, z) {
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    return [(this.rect.left + ((v.x + 1) / 2) * this.rect.width) / window.innerWidth, (this.rect.top + ((1 - v.y) / 2) * this.rect.height) / window.innerHeight];
  }

  addModel(key, object) { this.models.set(key, object); }

  makeBody(o) {
    const group = new THREE.Group();
    let body;
    if (o.shape === 'model' && this.models.has(o.modelKey)) {
      body = this.models.get(o.modelKey).clone(true);
      body.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
    } else {
      const g = this.geoms.get(o.shape) || (this.geoms.set(o.shape, geometryFor(o.shape)), this.geoms.get(o.shape));
      body = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: o.color, roughness: 0.38, metalness: 0.08, flatShading: o.shape === 'pyramid' }));
      body.castShadow = true; body.receiveShadow = true;
      if (o.shape !== 'sphere') {
        const edges = new THREE.LineSegments(new THREE.EdgesGeometry(g, 25), new THREE.LineBasicMaterial({ color: 0xEAEFF5, transparent: true, opacity: 0.22 }));
        body.add(edges);
      }
      const outline = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.BackSide }));
      outline.scale.setScalar(1.07); outline.visible = false;
      group.add(outline);
      group.userData.outline = outline;
    }
    group.add(body);
    group.userData.body = body;
    return group;
  }

  /** Make the meshes match the scene model. state: { hover, selected, dragging, scaling } */
  sync(scene, state, physics) {
    const live = new Set(scene.objects.map((o) => o.id));
    for (const [id, m] of this.meshes) if (!live.has(id)) { this.scene.remove(m.group); this.meshes.delete(id); }
    for (const o of scene.objects) {
      let m = this.meshes.get(o.id);
      const needModel = o.shape === 'model' && this.models.has(o.modelKey);
      if (!m || (o.shape === 'model' && m.hasModel !== needModel)) {
        if (m) this.scene.remove(m.group);
        m = { group: this.makeBody(o), hasModel: needModel };
        this.meshes.set(o.id, m); this.scene.add(m.group);
      }
      const R = composeMatrix(o);  // translate, rotate about three axes, shear, non-uniform scale / reflection
      m.group.matrixAutoUpdate = false;
      m.group.matrix.set(R[0][0], R[0][1], R[0][2], R[0][3], R[1][0], R[1][1], R[1][2], R[1][3], R[2][0], R[2][1], R[2][2], R[2][3], 0, 0, 0, 1);
      m.group.matrixWorldNeedsUpdate = true;
      const body = m.group.userData.body;
      if (body) {
        const physicsBody = physics?.getBody(o.id);
        if (physicsBody) body.scale.set(
          physicsBody.strainScale[0],
          physicsBody.strainScale[1],
          physicsBody.strainScale[2],
        );
        else body.scale.set(1, 1, 1);
      }
      if (body.material?.color && body.material.color.getHexString() !== o.color.slice(1).toLowerCase()) body.material.color.set(o.color);
      const outline = m.group.userData.outline;
      if (outline) {
        const sel = o.id === state.selected, hov = o.id === state.hover;
        outline.visible = sel || hov;
        outline.material.color.set(sel ? (state.scaling ? 0x7EC4EE : state.dragging ? 0x6BCB9E : 0x4EA8DE) : 0x6BCB9E);
      }
      if (body.material?.emissive) body.material.emissive.set(o.id === state.selected ? 0x0F2433 : 0x000000);
    }
  }
  setRing(pos) { this.ring.visible = !!pos; if (pos) { this.ring.position.set(pos[0], 0.03, pos[1]); this.ring.scale.setScalar(1 + 0.06 * Math.sin(this.time * 4)); } }

  render(time) { this.time = time; this.renderer.render(this.scene, this.camera); }
  screenshot() { this.renderer.render(this.scene, this.camera); return this.canvas.toDataURL('image/png'); }
}

export { HALF };
