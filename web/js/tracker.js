// Webcam + MediaPipe HandLandmarker. Frames stay in this page: nothing is uploaded or stored.

export class Tracker {
  constructor(video) {
    this.video = video;
    this.landmarker = null;
    this.stream = null;
    this.lastVideoTime = -1;
    this.lastHands = [];
    this.brightness = -1;
    this._probe = document.createElement('canvas');
    this._probe.width = 32; this._probe.height = 24;
    this._probeAt = 0;
    this.inferenceMs = 0;
    this.delegate = '';
  }

  /** Throws with a readable message when the camera or model cannot start. */
  async start(deviceId = '') {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser cannot use a camera. Try the latest Chrome, Edge or Firefox.');
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 }, ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: 'user' }) }, audio: false });
    } catch (e) {
      const name = e?.name || '';
      if (name === 'NotAllowedError') throw new Error('Camera access was blocked. You can allow it from the lock icon in the address bar, or keep using the mouse.');
      if (name === 'NotFoundError' || name === 'OverconstrainedError') throw new Error('No camera was found. Check that it is connected and not used by another app.');
      throw new Error('The camera could not start. Close other apps that use it and try again.');
    }
    this.video.srcObject = this.stream;
    await this.video.play();
    if (!this.landmarker) await this.loadModel();
  }

  async loadModel() {
    const { FilesetResolver, HandLandmarker } = await import('../vendor/mediapipe/vision_bundle.mjs');
    const fileset = await FilesetResolver.forVisionTasks(new URL('../vendor/mediapipe', import.meta.url).href);
    const make = (delegate) => HandLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: new URL('../models/hand_landmarker.task', import.meta.url).href, delegate },
      runningMode: 'VIDEO', numHands: 2, minHandDetectionConfidence: 0.5, minHandPresenceConfidence: 0.5, minTrackingConfidence: 0.5,
    });
    try { this.landmarker = await make('GPU'); this.delegate = 'GPU'; }
    catch { this.landmarker = await make('CPU'); this.delegate = 'CPU'; }
  }

  get running() { return !!this.stream && !!this.landmarker; }
  get aspect() { return this.video.videoWidth && this.video.videoHeight ? this.video.videoWidth / this.video.videoHeight : 4 / 3; }

  /** Returns [{ points: [[x, y] x21], score }] for the newest frame (the previous result if there is no new frame). */
  detect(nowMs) {
    if (!this.running || this.video.readyState < 2) return this.lastHands;
    if (this.video.currentTime === this.lastVideoTime) return this.lastHands;
    this.lastVideoTime = this.video.currentTime;
    const t0 = performance.now();
    const r = this.landmarker.detectForVideo(this.video, nowMs);
    this.inferenceMs = 0.9 * this.inferenceMs + 0.1 * (performance.now() - t0);
    this.lastHands = (r.landmarks || []).map((pts, i) => ({ points: pts.map((p) => [p.x, p.y]), world: (r.worldLandmarks?.[i] || []).map((p) => [p.x, p.y, p.z]), score: r.handednesses?.[i]?.[0]?.score ?? 1 }));
    if (nowMs - this._probeAt > 500) { this._probeAt = nowMs; this.measureBrightness(); }
    return this.lastHands;
  }

  measureBrightness() {
    try {
      const c = this._probe.getContext('2d', { willReadFrequently: true });
      c.drawImage(this.video, 0, 0, 32, 24);
      const d = c.getImageData(0, 0, 32, 24).data;
      let s = 0;
      for (let i = 0; i < d.length; i += 4) s += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
      this.brightness = s / (d.length / 4) / 255;
    } catch { /* ignore */ }
  }

  async cameras() {
    try { return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput'); } catch { return []; }
  }

  stop() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null; this.video.srcObject = null; this.lastHands = [];
  }
}
