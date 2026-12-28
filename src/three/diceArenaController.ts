import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import type { DiceFramePose, DiceValues, DieKey, GamePhase, LockedRows, RowKey } from '../sim';
import { soundEngine, vibrate } from './soundEngine';

interface DieEntry {
  id: DieKey;
  type: 'white' | RowKey;
  mesh: THREE.Mesh;
  ring: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
  body: CANNON.Body;
  active: boolean;
  value: number;
  snapTargetQuat: THREE.Quaternion | null;
  remotePos: THREE.Vector3 | null;
  remoteQuat: THREE.Quaternion | null;
}

const FACE_NORMALS: ReadonlyArray<{ normal: THREE.Vector3; value: number }> = [
  { normal: new THREE.Vector3(1, 0, 0), value: 3 },
  { normal: new THREE.Vector3(-1, 0, 0), value: 4 },
  { normal: new THREE.Vector3(0, 1, 0), value: 1 },
  { normal: new THREE.Vector3(0, -1, 0), value: 6 },
  { normal: new THREE.Vector3(0, 0, 1), value: 2 },
  { normal: new THREE.Vector3(0, 0, -1), value: 5 },
];

/**
 * Pure Three.js + Cannon-es controller for the 3D dice tray.
 * Receives state updates via method calls from the React wrapper and never reads global GameState.
 */
export class DiceArenaController {
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private renderer: THREE.WebGLRenderer | null = null;
  private world: CANNON.World | null = null;
  private diceList: DieEntry[] = [];
  private isRolling = false;
  private remoteRolling = false;
  private rollStartTime = 0;
  private lastNetEmit = 0;
  private lastRemoteClack = 0;
  private onSettledCallback: ((results: Partial<DiceValues>) => void) | null = null;
  private onFrameEmitCallback: ((frames: DiceFramePose[]) => void) | null = null;
  private onFinalEmitCallback: ((poses: DiceFramePose[]) => void) | null = null;
  private camOrbit = {
    yaw: 0,
    pitch: 0.92,
    targetYaw: 0,
    targetPitch: 0.92,
    dragging: false,
    lastX: 0,
    lastY: 0,
  };
  private readonly trayHalfW = 4.4;
  private readonly trayHalfD = 2.6;
  private readonly dieSize = 0.98;
  private lastFrameTime = 0;
  private lastRafTimestamp = 0;
  private rafId: number | null = null;
  private rollWatchdogTimer: ReturnType<typeof setTimeout> | null = null;
  private wrapper: HTMLElement | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private cleanupListeners: Array<() => void> = [];
  private physMats!: {
    diceMat: CANNON.Material;
    floorMat: CANNON.Material;
    wallMat: CANNON.Material;
  };
  private disposed = false;

  mount(canvas: HTMLCanvasElement, wrapper: HTMLElement): boolean {
    this.disposed = false;
    this.wrapper = wrapper;

    try {
      this.renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        powerPreference: 'high-performance',
      });
    } catch {
      // Headless/jsdom/happy-dom without WebGL: degrade gracefully without crashing React
      return false;
    }

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#09151e');

    this.camera = new THREE.PerspectiveCamera(
      42,
      Math.max(1, wrapper.clientWidth) / Math.max(1, wrapper.clientHeight),
      0.1,
      60,
    );

    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    const hemi = new THREE.HemisphereLight(0xfffbeb, 0x0f172a, 0.85);
    this.scene.add(hemi);

    const dirLight = new THREE.DirectionalLight(0xffffff, 1.15);
    dirLight.position.set(4.5, 11, 5.5);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.width = 1024;
    dirLight.shadow.mapSize.height = 1024;
    dirLight.shadow.camera.near = 2;
    dirLight.shadow.camera.far = 25;
    dirLight.shadow.camera.left = -6;
    dirLight.shadow.camera.right = 6;
    dirLight.shadow.camera.top = 5;
    dirLight.shadow.camera.bottom = -5;
    dirLight.shadow.bias = -0.001;
    this.scene.add(dirLight);

    const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.45);
    rimLight.position.set(-6, 5, -4);
    this.scene.add(rimLight);

    this.world = new CANNON.World();
    this.world.gravity.set(0, -28, 0);
    this.world.broadphase = new CANNON.NaiveBroadphase();
    (this.world.solver as CANNON.GSSolver).iterations = 14;

    const diceMat = new CANNON.Material('diceMat');
    const floorMat = new CANNON.Material('floorMat');
    const wallMat = new CANNON.Material('wallMat');
    this.world.addContactMaterial(
      new CANNON.ContactMaterial(diceMat, floorMat, { friction: 0.36, restitution: 0.34 }),
    );
    this.world.addContactMaterial(
      new CANNON.ContactMaterial(diceMat, wallMat, { friction: 0.25, restitution: 0.58 }),
    );
    this.world.addContactMaterial(
      new CANNON.ContactMaterial(diceMat, diceMat, { friction: 0.25, restitution: 0.48 }),
    );
    this.physMats = { diceMat, floorMat, wallMat };

    this.buildTray();
    this.createAllDice();
    this.bindPointerControls(wrapper);
    this.resize();

    const onWinResize = () => this.resize();
    window.addEventListener('resize', onWinResize);
    this.cleanupListeners.push(() => window.removeEventListener('resize', onWinResize));

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(wrapper);
    }

    const loop = (ts: number) => {
      if (this.disposed) return;
      this.update(ts);
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
    return true;
  }

  dispose(): void {
    this.disposed = true;
    this.clearRollWatchdog();
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.cleanupListeners.forEach((fn) => fn());
    this.cleanupListeners = [];
    this.onSettledCallback = null;
    this.onFrameEmitCallback = null;
    this.onFinalEmitCallback = null;
    this.isRolling = false;
    this.remoteRolling = false;
    this.diceList = [];
    if (this.renderer) {
      this.renderer.dispose();
      this.renderer = null;
    }
    this.scene = null;
    this.camera = null;
    this.world = null;
    this.wrapper = null;
  }

  setLockedColors(lockedRows: LockedRows): void {
    this.diceList.forEach((d) => {
      const shouldBeActive = d.type === 'white' ? true : !lockedRows[d.type];
      if (d.active !== shouldBeActive) {
        d.active = shouldBeActive;
        d.mesh.visible = shouldBeActive;
        d.ring.visible = shouldBeActive;
        if (!shouldBeActive) {
          d.body.position.set(0, -25, 0);
          d.body.velocity.set(0, 0, 0);
          d.body.angularVelocity.set(0, 0, 0);
          d.body.sleep();
        } else {
          d.body.wakeUp();
        }
      }
    });
  }

  highlightDice(phase: GamePhase): void {
    this.diceList.forEach((d) => {
      if (!d.active) return;
      if (phase === 'PHASE_1') {
        d.ringMat.opacity = d.type === 'white' ? 0.85 : 0.12;
      } else if (phase === 'PHASE_2') {
        d.ringMat.opacity = 0.65;
      } else {
        d.ringMat.opacity = 0;
      }
    });
  }

  arrangeDiceIdle(): void {
    const activeDice = this.diceList.filter((d) => d.active);
    const cols = 3;
    activeDice.forEach((d, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = (col - 1) * 1.65;
      const z = (row - 0.5) * 1.5;
      d.body.velocity.set(0, 0, 0);
      d.body.angularVelocity.set(0, 0, 0);
      d.body.position.set(x, this.dieSize / 2, z);
      d.body.quaternion.set(0, 0, 0, 1);
      d.mesh.position.set(x, this.dieSize / 2, z);
      d.mesh.quaternion.set(0, 0, 0, 1);
      d.ring.position.set(x, 0.02, z);
      d.ringMat.opacity = 0;
    });
  }

  roll(
    onSettled: (results: Partial<DiceValues>) => void,
    netHooks?: {
      onFrame?: (frames: DiceFramePose[]) => void;
      onFinal?: (poses: DiceFramePose[]) => void;
    },
  ): void {
    // Fallback if WebGL was not available (e.g., happy-dom tests)
    if (!this.renderer || this.diceList.length === 0) {
      soundEngine.playRollLaunch();
      const randDie = () => 1 + Math.floor(Math.random() * 6);
      setTimeout(() => {
        if (this.disposed) return;
        soundEngine.playDiceSettled();
        onSettled({
          white1: randDie(),
          white2: randDie(),
          red: randDie(),
          yellow: randDie(),
          green: randDie(),
          blue: randDie(),
        });
      }, 150);
      return;
    }

    if (this.isRolling) return;
    this.isRolling = true;
    this.remoteRolling = false;
    this.rollStartTime = performance.now();
    this.lastNetEmit = 0;
    this.onSettledCallback = onSettled;
    this.onFrameEmitCallback = netHooks?.onFrame ?? null;
    this.onFinalEmitCallback = netHooks?.onFinal ?? null;

    soundEngine.playRollLaunch();
    vibrate([15, 20, 15]);

    const activeDice = this.diceList.filter((d) => d.active);
    activeDice.forEach((d, i) => {
      d.snapTargetQuat = null;
      d.remotePos = null;
      d.remoteQuat = null;
      d.ringMat.opacity = 0;
      d.body.wakeUp();

      const startX = -this.trayHalfW + 1.1 + (i % 2) * 0.95 + (Math.random() - 0.5) * 0.35;
      const startY = 3.2 + i * 0.48 + Math.random() * 0.4;
      const startZ = (i - (activeDice.length - 1) / 2) * 0.72 + (Math.random() - 0.5) * 0.4;

      d.body.position.set(startX, startY, startZ);
      d.body.quaternion.setFromEuler(
        Math.random() * Math.PI * 2,
        Math.random() * Math.PI * 2,
        Math.random() * Math.PI * 2,
      );

      d.body.velocity.set(
        7.5 + Math.random() * 4.5,
        -1.5 + Math.random() * 2.0,
        (Math.random() - 0.5) * 6.5,
      );
      d.body.angularVelocity.set(
        (Math.random() - 0.5) * 26,
        (Math.random() - 0.5) * 26,
        (Math.random() - 0.5) * 26,
      );

      d.mesh.position.set(d.body.position.x, d.body.position.y, d.body.position.z);
      d.mesh.quaternion.set(
        d.body.quaternion.x,
        d.body.quaternion.y,
        d.body.quaternion.z,
        d.body.quaternion.w,
      );
    });

    this.scheduleRollWatchdog();
  }

  private clearRollWatchdog(): void {
    if (this.rollWatchdogTimer !== null) {
      clearTimeout(this.rollWatchdogTimer);
      this.rollWatchdogTimer = null;
    }
  }

  private stepLocalRollPhysics(dt: number): boolean {
    if (!this.world) return true;
    this.world.step(1 / 60, dt, 4);
    let allSettled = true;
    this.diceList.forEach((d) => {
      if (!d.active) return;
      d.body.position.x = Math.max(
        -this.trayHalfW + 0.55,
        Math.min(this.trayHalfW - 0.55, d.body.position.x),
      );
      d.body.position.z = Math.max(
        -this.trayHalfD + 0.55,
        Math.min(this.trayHalfD - 0.55, d.body.position.z),
      );
      if (d.body.position.y < this.dieSize / 2) d.body.position.y = this.dieSize / 2;

      d.mesh.position.set(d.body.position.x, d.body.position.y, d.body.position.z);
      d.mesh.quaternion.set(
        d.body.quaternion.x,
        d.body.quaternion.y,
        d.body.quaternion.z,
        d.body.quaternion.w,
      );

      const linSpeed = d.body.velocity.length();
      const angSpeed = d.body.angularVelocity.length();
      if (linSpeed > 0.1 || angSpeed > 0.15 || d.body.position.y > this.dieSize * 0.72) {
        allSettled = false;
      }
    });
    return allSettled;
  }

  private finishLocalRoll(): void {
    if (!this.isRolling) return;
    this.clearRollWatchdog();
    this.isRolling = false;
    const results: Partial<DiceValues> = {};
    this.diceList.forEach((d) => {
      if (!d.active) return;
      d.body.velocity.set(0, 0, 0);
      d.body.angularVelocity.set(0, 0, 0);
      const read = this.readTopFace(d);
      d.value = read.value;
      d.snapTargetQuat = this.computeUprightSnapQuaternion(d, read.localNormal);
      results[d.id] = read.value;
    });

    soundEngine.playDiceSettled();
    vibrate(16);

    if (this.onFinalEmitCallback) {
      const finalCb = this.onFinalEmitCallback;
      this.onFinalEmitCallback = null;
      this.onFrameEmitCallback = null;
      finalCb(this.captureDiceFrames(true));
    } else {
      this.onFrameEmitCallback = null;
    }

    if (this.onSettledCallback) {
      const cb = this.onSettledCallback;
      this.onSettledCallback = null;
      cb(results);
    }
  }

  private scheduleRollWatchdog(): void {
    this.clearRollWatchdog();
    if (!this.isRolling || this.disposed) return;
    this.rollWatchdogTimer = setTimeout(() => {
      this.rollWatchdogTimer = null;
      if (!this.isRolling || this.disposed) return;

      const now = performance.now();
      const isHidden =
        typeof document !== 'undefined' && document.visibilityState === 'hidden';
      const rafStalled = now - this.lastRafTimestamp > 300;

      if (isHidden || rafStalled) {
        // Lorsque l'onglet hôte est en arrière-plan, requestAnimationFrame est suspendu :
        // on avance la physique Cannon-es par paliers bornés pour garantir un tirage autoritaire.
        let allSettled = false;
        for (let step = 0; step < 30; step++) {
          allSettled = this.stepLocalRollPhysics(1 / 60);
          if (allSettled) break;
        }
        if (this.onFrameEmitCallback) {
          this.onFrameEmitCallback(this.captureDiceFrames(false));
        }
        const elapsed = performance.now() - this.rollStartTime;
        if (allSettled || elapsed > 2000) {
          this.finishLocalRoll();
          return;
        }
      }

      this.scheduleRollWatchdog();
    }, 350);
  }

  startRemoteRoll(): void {
    this.clearRollWatchdog();
    this.isRolling = false;
    this.remoteRolling = true;
    this.rollStartTime = performance.now();
    this.diceList.forEach((d) => {
      d.snapTargetQuat = null;
      d.ringMat.opacity = 0;
    });
    soundEngine.playRollLaunch();
    vibrate([15, 20, 15]);
  }

  applyRemoteFrames(frames: ReadonlyArray<DiceFramePose>): void {
    if (!this.renderer || !Array.isArray(frames)) return;
    const now = performance.now();
    let bounced = false;
    frames.forEach((f) => {
      const d = this.diceList.find((item) => item.id === f.id);
      if (!d || !d.active) return;
      if (!d.remotePos) d.remotePos = new THREE.Vector3();
      if (!d.remoteQuat) d.remoteQuat = new THREE.Quaternion();
      if (d.remotePos.y > 0.62 && f.p[1] <= 0.62) bounced = true;
      d.remotePos.set(f.p[0], f.p[1], f.p[2]);
      d.remoteQuat.set(f.q[0], f.q[1], f.q[2], f.q[3]);
    });
    if (bounced && now - this.lastRemoteClack > 70) {
      this.lastRemoteClack = now;
      soundEngine.playDiceClack(6 + Math.random() * 4);
    }
  }

  finishRemoteRoll(finalPoses: ReadonlyArray<DiceFramePose>): void {
    this.remoteRolling = false;
    if (Array.isArray(finalPoses)) {
      finalPoses.forEach((f) => {
        const d = this.diceList.find((item) => item.id === f.id);
        if (!d || !d.active) return;
        d.remotePos = new THREE.Vector3(f.p[0], this.dieSize / 2, f.p[2]);
        d.snapTargetQuat = new THREE.Quaternion(f.q[0], f.q[1], f.q[2], f.q[3]);
        d.value = f.v;
      });
    }
    soundEngine.playDiceSettled();
    vibrate(16);
  }

  private captureDiceFrames(useSnapQuat = false): DiceFramePose[] {
    return this.diceList
      .filter((d) => d.active)
      .map((d) => {
        const q = useSnapQuat && d.snapTargetQuat ? d.snapTargetQuat : d.mesh.quaternion;
        return {
          id: d.id,
          v: d.value,
          p: [
            Number(d.mesh.position.x.toFixed(3)),
            Number(d.mesh.position.y.toFixed(3)),
            Number(d.mesh.position.z.toFixed(3)),
          ],
          q: [
            Number(q.x.toFixed(4)),
            Number(q.y.toFixed(4)),
            Number(q.z.toFixed(4)),
            Number(q.w.toFixed(4)),
          ],
        };
      });
  }

  private createRoundedDieGeometry(size: number, radius: number, segments = 6): THREE.BoxGeometry {
    const geo = new THREE.BoxGeometry(size, size, size, segments, segments, segments);
    const pos = geo.attributes.position;
    const half = size / 2;
    const inner = half - radius;
    const v = new THREE.Vector3();
    const clamped = new THREE.Vector3();

    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      clamped.set(
        Math.max(-inner, Math.min(inner, v.x)),
        Math.max(-inner, Math.min(inner, v.y)),
        Math.max(-inner, Math.min(inner, v.z)),
      );
      const diff = v.clone().sub(clamped);
      const len = diff.length();
      if (len > 0.00001) {
        diff.multiplyScalar(radius / len);
        v.copy(clamped).add(diff);
        pos.setXYZ(i, v.x, v.y, v.z);
      }
    }
    geo.computeVertexNormals();
    return geo;
  }

  private createPipTexture(
    value: number,
    bgColor: string,
    pipColor: string,
    borderShade: string,
  ): THREE.CanvasTexture {
    const size = 256;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d')!;

    const grad = ctx.createRadialGradient(
      size * 0.35,
      size * 0.3,
      18,
      size * 0.5,
      size * 0.5,
      size * 0.72,
    );
    grad.addColorStop(0, bgColor);
    grad.addColorStop(1, borderShade);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 10;
    ctx.strokeRect(10, 10, size - 20, size - 20);

    const p1 = size * 0.27;
    const p2 = size * 0.5;
    const p3 = size * 0.73;
    const layouts: Record<number, Array<[number, number]>> = {
      1: [[p2, p2]],
      2: [
        [p1, p1],
        [p3, p3],
      ],
      3: [
        [p1, p1],
        [p2, p2],
        [p3, p3],
      ],
      4: [
        [p1, p1],
        [p3, p1],
        [p1, p3],
        [p3, p3],
      ],
      5: [
        [p1, p1],
        [p3, p1],
        [p2, p2],
        [p1, p3],
        [p3, p3],
      ],
      6: [
        [p1, p1],
        [p3, p1],
        [p1, p2],
        [p3, p2],
        [p1, p3],
        [p3, p3],
      ],
    };

    const pipR = value === 1 ? 26 : 21;
    (layouts[value] || []).forEach(([x, y]) => {
      ctx.beginPath();
      ctx.arc(x, y + 2, pipR + 2, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(x, y, pipR, 0, Math.PI * 2);
      ctx.fillStyle = pipColor;
      ctx.fill();

      ctx.beginPath();
      ctx.arc(x - pipR * 0.28, y - pipR * 0.28, pipR * 0.22, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,0.28)';
      ctx.fill();
    });

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  private buildTray(): void {
    if (!this.scene || !this.world) return;
    const w = this.trayHalfW * 2;
    const d = this.trayHalfD * 2;

    const feltCanvas = document.createElement('canvas');
    feltCanvas.width = 256;
    feltCanvas.height = 256;
    const fctx = feltCanvas.getContext('2d')!;
    const fg = fctx.createRadialGradient(128, 128, 10, 128, 128, 180);
    fg.addColorStop(0, '#065f46');
    fg.addColorStop(1, '#022c22');
    fctx.fillStyle = fg;
    fctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 1600; i++) {
      fctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.06)';
      fctx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
    }
    const feltTex = new THREE.CanvasTexture(feltCanvas);
    feltTex.colorSpace = THREE.SRGBColorSpace;

    const floorMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(w + 0.6, d + 0.6),
      new THREE.MeshStandardMaterial({ map: feltTex, roughness: 0.9, metalness: 0.02 }),
    );
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.receiveShadow = true;
    this.scene.add(floorMesh);

    const floorBody = new CANNON.Body({ mass: 0, material: this.physMats.floorMat });
    floorBody.addShape(new CANNON.Plane());
    floorBody.quaternion.setFromAxisAngle(new CANNON.Vec3(1, 0, 0), -Math.PI / 2);
    this.world.addBody(floorBody);

    const woodMat = new THREE.MeshStandardMaterial({
      color: 0x5c341d,
      roughness: 0.5,
      metalness: 0.08,
    });
    const wallH = 1.05;
    const wallT = 0.42;

    const walls: Array<{ pos: [number, number, number]; size: [number, number, number] }> = [
      { pos: [0, wallH / 2, -this.trayHalfD - wallT / 2], size: [w + wallT * 2, wallH, wallT] },
      { pos: [0, wallH / 2, this.trayHalfD + wallT / 2], size: [w + wallT * 2, wallH, wallT] },
      { pos: [-this.trayHalfW - wallT / 2, wallH / 2, 0], size: [wallT, wallH, d] },
      { pos: [this.trayHalfW + wallT / 2, wallH / 2, 0], size: [wallT, wallH, d] },
    ];

    walls.forEach((wl) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(...wl.size), woodMat);
      mesh.position.set(...wl.pos);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.scene!.add(mesh);

      const pBody = new CANNON.Body({ mass: 0, material: this.physMats.wallMat });
      pBody.addShape(new CANNON.Box(new CANNON.Vec3(wl.size[0] / 2, 4, wl.size[2] / 2)));
      pBody.position.set(wl.pos[0], 3.5, wl.pos[2]);
      this.world!.addBody(pBody);
    });
  }

  private createAllDice(): void {
    if (!this.scene || !this.world) return;
    const specs: Array<{
      id: DieKey;
      type: 'white' | RowKey;
      bg: string;
      shade: string;
      pip: string;
      ringColor: string;
    }> = [
      { id: 'white1', type: 'white', bg: '#f8fafc', shade: '#cbd5e1', pip: '#0f172a', ringColor: '#ffffff' },
      { id: 'white2', type: 'white', bg: '#f8fafc', shade: '#cbd5e1', pip: '#0f172a', ringColor: '#ffffff' },
      { id: 'red', type: 'red', bg: '#ef4444', shade: '#b91c1c', pip: '#ffffff', ringColor: '#f87171' },
      { id: 'yellow', type: 'yellow', bg: '#facc15', shade: '#ca8a04', pip: '#1e293b', ringColor: '#fde047' },
      { id: 'green', type: 'green', bg: '#22c55e', shade: '#15803d', pip: '#ffffff', ringColor: '#4ade80' },
      { id: 'blue', type: 'blue', bg: '#3b82f6', shade: '#1d4ed8', pip: '#ffffff', ringColor: '#60a5fa' },
    ];

    const sharedGeo = this.createRoundedDieGeometry(this.dieSize, this.dieSize * 0.16, 6);
    const faceOrder = [3, 4, 1, 6, 2, 5];

    specs.forEach((spec) => {
      const mats = faceOrder.map(
        (val) =>
          new THREE.MeshStandardMaterial({
            map: this.createPipTexture(val, spec.bg, spec.pip, spec.shade),
            roughness: 0.24,
            metalness: 0.06,
          }),
      );

      const mesh = new THREE.Mesh(sharedGeo, mats);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.scene!.add(mesh);

      const ringGeo = new THREE.RingGeometry(this.dieSize * 0.62, this.dieSize * 0.78, 32);
      const ringMat = new THREE.MeshBasicMaterial({
        color: spec.ringColor,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.02;
      this.scene!.add(ring);

      const half = this.dieSize / 2;
      const body = new CANNON.Body({
        mass: 1.2,
        material: this.physMats.diceMat,
        linearDamping: 0.12,
        angularDamping: 0.14,
      });
      body.addShape(new CANNON.Box(new CANNON.Vec3(half, half, half)));

      body.addEventListener('collide', (e: { contact: CANNON.ContactEquation }) => {
        if (!this.isRolling) return;
        const impact = Math.abs(e.contact.getImpactVelocityAlongNormal());
        if (impact > 1.4) {
          soundEngine.playDiceClack(impact);
          if (impact > 6.5) vibrate(8);
        }
      });

      this.world!.addBody(body);

      this.diceList.push({
        id: spec.id,
        type: spec.type,
        mesh,
        ring,
        ringMat,
        body,
        active: true,
        value: 1,
        snapTargetQuat: null,
        remotePos: null,
        remoteQuat: null,
      });
    });

    this.arrangeDiceIdle();
  }

  private readTopFace(die: DieEntry): { value: number; localNormal: THREE.Vector3 } {
    let bestDot = -Infinity;
    let bestVal = 1;
    let bestNormalLocal = FACE_NORMALS[2].normal;
    const worldUp = new THREE.Vector3(0, 1, 0);

    for (const f of FACE_NORMALS) {
      const worldNormal = f.normal.clone().applyQuaternion(die.mesh.quaternion);
      const dot = worldNormal.dot(worldUp);
      if (dot > bestDot) {
        bestDot = dot;
        bestVal = f.value;
        bestNormalLocal = f.normal;
      }
    }
    return { value: bestVal, localNormal: bestNormalLocal };
  }

  private computeUprightSnapQuaternion(
    die: DieEntry,
    localNormal: THREE.Vector3,
  ): THREE.Quaternion {
    const currentWorldNormal = localNormal
      .clone()
      .applyQuaternion(die.mesh.quaternion)
      .normalize();
    const worldUp = new THREE.Vector3(0, 1, 0);
    const deltaQ = new THREE.Quaternion().setFromUnitVectors(currentWorldNormal, worldUp);
    return deltaQ.multiply(die.mesh.quaternion).normalize();
  }

  private bindPointerControls(wrapper: HTMLElement): void {
    const onStart = (x: number, y: number) => {
      this.camOrbit.dragging = true;
      this.camOrbit.lastX = x;
      this.camOrbit.lastY = y;
    };
    const onMove = (x: number, y: number) => {
      if (!this.camOrbit.dragging) return;
      const dx = x - this.camOrbit.lastX;
      const dy = y - this.camOrbit.lastY;
      this.camOrbit.lastX = x;
      this.camOrbit.lastY = y;
      this.camOrbit.targetYaw = Math.max(
        -0.65,
        Math.min(0.65, this.camOrbit.targetYaw - dx * 0.006),
      );
      this.camOrbit.targetPitch = Math.max(
        0.58,
        Math.min(1.38, this.camOrbit.targetPitch + dy * 0.005),
      );
    };
    const onEnd = () => {
      this.camOrbit.dragging = false;
    };

    const onMouseDown = (e: MouseEvent) => onStart(e.clientX, e.clientY);
    const onMouseMove = (e: MouseEvent) => onMove(e.clientX, e.clientY);
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 1) onStart(e.touches[0].clientX, e.touches[0].clientY);
    };
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 1) onMove(e.touches[0].clientX, e.touches[0].clientY);
    };

    wrapper.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onEnd);
    wrapper.addEventListener('touchstart', onTouchStart, { passive: true });
    wrapper.addEventListener('touchmove', onTouchMove, { passive: true });
    wrapper.addEventListener('touchend', onEnd);

    this.cleanupListeners.push(() => {
      wrapper.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onEnd);
      wrapper.removeEventListener('touchstart', onTouchStart);
      wrapper.removeEventListener('touchmove', onTouchMove);
      wrapper.removeEventListener('touchend', onEnd);
    });
  }

  private resize(): void {
    if (!this.wrapper || !this.renderer || !this.camera) return;
    const w = this.wrapper.clientWidth;
    const h = this.wrapper.clientHeight;
    if (w <= 0 || h <= 0) return;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  private update(timestamp: number): void {
    if (!this.renderer || !this.scene || !this.camera || !this.world) return;
    this.lastRafTimestamp = performance.now();
    const dt = Math.min(0.05, (timestamp - (this.lastFrameTime || timestamp)) / 1000);
    this.lastFrameTime = timestamp;

    let allSettled = true;
    const elapsed = timestamp - this.rollStartTime;

    if (this.isRolling) {
      allSettled = this.stepLocalRollPhysics(dt);
    }

    this.diceList.forEach((d) => {
      if (!d.active) return;

      if (!this.isRolling) {
        if (this.remoteRolling) {
          if (d.remotePos) d.mesh.position.lerp(d.remotePos, 0.45);
          if (d.remoteQuat) d.mesh.quaternion.slerp(d.remoteQuat, 0.45);
        } else if (d.snapTargetQuat) {
          d.mesh.quaternion.slerp(d.snapTargetQuat, 0.22);
          if (d.remotePos) {
            d.mesh.position.x += (d.remotePos.x - d.mesh.position.x) * 0.22;
            d.mesh.position.z += (d.remotePos.z - d.mesh.position.z) * 0.22;
          }
          d.mesh.position.y += (this.dieSize / 2 - d.mesh.position.y) * 0.22;
        }
      }

      d.ring.position.set(d.mesh.position.x, 0.02, d.mesh.position.z);
      if (d.ringMat.opacity > 0.2) {
        const pulse = 1 + Math.sin(timestamp * 0.007) * 0.06;
        d.ring.scale.set(pulse, pulse, 1);
      }
    });

    if (this.isRolling && this.onFrameEmitCallback && timestamp - this.lastNetEmit >= 33) {
      this.lastNetEmit = timestamp;
      this.onFrameEmitCallback(this.captureDiceFrames(false));
    }

    if (this.isRolling && ((elapsed > 550 && allSettled) || elapsed > 2300)) {
      this.finishLocalRoll();
    }

    this.camOrbit.yaw += (this.camOrbit.targetYaw - this.camOrbit.yaw) * 0.1;
    this.camOrbit.pitch += (this.camOrbit.targetPitch - this.camOrbit.pitch) * 0.1;

    const aspect = this.camera.aspect || 1.6;
    const baseDist = aspect < 1.35 ? 10.6 : aspect < 1.75 ? 9.6 : 8.8;
    const camX = Math.sin(this.camOrbit.yaw) * Math.cos(this.camOrbit.pitch) * baseDist;
    const camY = Math.sin(this.camOrbit.pitch) * baseDist;
    const camZ = Math.cos(this.camOrbit.yaw) * Math.cos(this.camOrbit.pitch) * baseDist;

    this.camera.position.set(camX, camY, camZ);
    this.camera.lookAt(0, 0, 0.15);

    this.renderer.render(this.scene, this.camera);
  }
}
