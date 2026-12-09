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
    this.puzzleGroup = new THREE.Group();
    this.scene.add(this.puzzleGroup);
    this._puzzleKey = '';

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
    const grid = new THREE.GridHelper(40, 40, 0x4B5665, 0x2D3744);
    grid.material.transparent = true; grid.material.opacity = 0.55; grid.position.y = 0.002;
    this.scene.add(grid);
    const edge = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([[-7.6, -5.6], [7.6, -5.6], [7.6, 5.6], [-7.6, 5.6]].map(([x, z]) => new THREE.Vector3(x, 0.01, z))),
      new THREE.LineBasicMaterial({ color: 0x5B8CE8, transparent: true, opacity: 0.40 }));
    this.scene.add(edge);

    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.78, 1.0, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x39856A, side: THREE.DoubleSide, transparent: true, opacity: 0.90 }));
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
      let g;
      if (o.shape === 'cube' && o.half) {
        g = new THREE.BoxGeometry(o.half[0] * 2, o.half[1] * 2, o.half[2] * 2);
      } else {
        g = this.geoms.get(o.shape) || (this.geoms.set(o.shape, geometryFor(o.shape)), this.geoms.get(o.shape));
      }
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
        outline.material.color.set(sel ? (state.scaling ? 0xE47752 : state.dragging ? 0x39856A : 0x315CDB) : 0x5B8CE8);
      }
      if (body.material?.emissive) body.material.emissive.set(o.id === state.selected ? 0x0E1B3A : 0x000000);
    }
  }
  setRing(pos) { this.ring.visible = !!pos; if (pos) { this.ring.position.set(pos[0], 0.03, pos[1]); this.ring.scale.setScalar(1 + 0.06 * Math.sin(this.time * 4)); } }

  syncPuzzle(puzzle) {
    if (!puzzle?.active || !puzzle.level) {
      if (this._puzzleKey) { this.puzzleGroup.clear(); this._puzzleKey = ''; }
      return;
    }
    const lv = puzzle.level;
    const matched = puzzle.lastValidation?.matchedTargets || [];
    const key = `${lv.id}:${matched.join(',')}`;
    if (key === this._puzzleKey) return;
    this._puzzleKey = key;
    this.puzzleGroup.clear();

    for (const env of lv.environment || []) {
      const h = env.half || [0.5, 0.5, 0.5];
      const g = new THREE.BoxGeometry(h[0] * 2, h[1] * 2, h[2] * 2);
      const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: env.color || '#364150', roughness: 0.72, metalness: 0.05 }));
      m.position.set(env.x, env.y, env.z);
      m.castShadow = true; m.receiveShadow = true;
      m.add(new THREE.LineSegments(new THREE.EdgesGeometry(g, 25), new THREE.LineBasicMaterial({ color: 0x8EA0B5, transparent: true, opacity: 0.25 })));
      this.puzzleGroup.add(m);
    }

    if (lv.targets) {
      lv.targets.forEach((t, idx) => {
        const isMatched = matched.includes(idx);
        const col = isMatched ? 0x39856A : 0x5B8CE8;
        const g = this.geoms.get(t.shape) || (this.geoms.set(t.shape, geometryFor(t.shape)), this.geoms.get(t.shape));
        const ghost = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: isMatched ? 0.28 : 0.16, depthWrite: false }));
        ghost.position.set(t.x, t.y, t.z);
        ghost.rotation.y = t.yaw ?? 0;
        ghost.add(new THREE.LineSegments(new THREE.EdgesGeometry(g, 25), new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: 0.75 })));
        this.puzzleGroup.add(ghost);
      });
    }

    if (lv.zones) {
      for (const z of lv.zones) {
        const disc = new THREE.Mesh(new THREE.CircleGeometry(z.radius, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x39856A, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false }));
        disc.position.set(z.x, 0.02, z.z);
        const ring = new THREE.Mesh(new THREE.RingGeometry(z.radius - 0.08, z.radius, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x39856A, side: THREE.DoubleSide }));
        ring.position.set(z.x, 0.025, z.z);
        this.puzzleGroup.add(disc, ring);
      }
    }

    if (lv.stackRule) {
      const sr = lv.stackRule;
      const heightRing = new THREE.Mesh(new THREE.RingGeometry(sr.radius - 0.05, sr.radius, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x5B8CE8, transparent: true, opacity: 0.55, side: THREE.DoubleSide }));
      heightRing.position.set(sr.center[0], sr.minTopY, sr.center[1]);
      this.puzzleGroup.add(heightRing);
    }

    if (lv.bridgeRule) {
      const br = lv.bridgeRule;
      const spanW = br.spanX[1] - br.spanX[0];
      const deckGuide = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(spanW, 0.08, 1.4)),
        new THREE.LineBasicMaterial({ color: 0x5B8CE8, transparent: true, opacity: 0.65 })
      );
      deckGuide.position.set((br.spanX[0] + br.spanX[1]) / 2, br.deckMinY + 0.04, 0);
      this.puzzleGroup.add(deckGuide);
    }
  }

  /** A ring that expands and fades where two things hit. strength 0..1 sets size; soft contacts glow warmer than hard ones. */
  addImpact(point, strength = 0.5, softness = 0) {
    this.impacts = this.impacts || [];
    if (this.impacts.length >= 16) this.removeImpact(this.impacts.shift());
    const mat = new THREE.MeshBasicMaterial({ color: softness > 0.4 ? 0xF5C26B : 0x8AA4FF, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthTest: false });
    const mesh = new THREE.Mesh(new THREE.RingGeometry(0.7, 1, 40), mat);
    mesh.position.set(point[0], Math.max(0.03, point[1]), point[2]);
    mesh.renderOrder = 10;
    this.scene.add(mesh);
    this.impacts.push({ mesh, born: this.time || 0, size: 0.35 + 0.9 * Math.min(1, Math.max(0, strength)) });
  }
  removeImpact(i) { this.scene.remove(i.mesh); i.mesh.geometry.dispose(); i.mesh.material.dispose(); }
  clearImpacts() { (this.impacts || []).forEach((i) => this.removeImpact(i)); this.impacts = []; }
  updateImpacts(time) {
    if (!this.impacts?.length) return;
    this.impacts = this.impacts.filter((i) => {
      const age = (time - i.born) / 450;  // time is in milliseconds
      if (age >= 1) { this.removeImpact(i); return false; }
      i.mesh.scale.setScalar(i.size * (0.4 + age));
      i.mesh.material.opacity = 0.9 * (1 - age);
      i.mesh.quaternion.copy(this.camera.quaternion);  // always faces the viewer
      return true;
    });
  }
  render(time) { this.time = time; this.updateImpacts(time); this.renderer.render(this.scene, this.camera); }
  screenshot() { this.renderer.render(this.scene, this.camera); return this.canvas.toDataURL('image/png'); }
}

export { HALF };
