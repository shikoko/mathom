// A model on a slow turntable, for the panel and an item's page: its light
// copy as scanned, on a disc of the theme's floor, turning while it's shown.
// A splat scan is drawn by Spark, loaded the first time one shows; a room's
// has its ceiling cut away, to see in from above.

import * as THREE from "three";
import type { SparkRenderer } from "@sparkjsdev/spark";
import { readTheme } from "../house3d/theme";
import { disposeModel, dress, loadLight } from "./light";

/** A splat scan's light copy: its size in metres (across, front to back, tall), and a room's ceiling. */
export interface SplatLook {
  size: [number, number, number];
  ceiling?: number | null;
}

type Spark = typeof import("@sparkjsdev/spark");

export class Turntable {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(26, 1, 0.01, 100);
  private host: HTMLElement;
  private model: THREE.Group | null = null;
  private disc: THREE.Mesh;
  private raf = 0;
  private spin = -0.5;
  private last = 0;
  private ticket = 0;
  /** Its front faces the camera this far round, eased to when it's turned. */
  private turn = 0;
  private shown = 0;
  private still: boolean;
  private spark: Promise<Spark> | null = null;
  private sparkRenderer: SparkRenderer | null = null;

  constructor(canvas: HTMLCanvasElement, host: HTMLElement, still: boolean) {
    this.host = host;
    this.still = still;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setClearColor(0x000000, 0);
    const p = readTheme(host).palette;
    // A disc of floor, fading out at its edge.
    const disc = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uTile: { value: p.tile }, uDot: { value: p.tileDot } },
      vertexShader: `varying vec2 vP; void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `
        uniform vec3 uTile, uDot;
        varying vec2 vP;
        void main() {
          float r = length(vP);
          vec2 g = mod(vP * 9.0 + 0.5, 1.0) - 0.5;
          float d = 1.0 - smoothstep(0.12, 0.16, length(g));
          gl_FragColor = vec4(mix(uTile, uDot, d * 0.8), 1.0 - smoothstep(0.75, 1.0, r));
        }`,
    });
    this.disc = new THREE.Mesh(new THREE.CircleGeometry(1, 64), disc);
    this.disc.rotation.x = -Math.PI / 2;
    this.scene.add(this.disc);
  }

  resize(w: number, h: number) {
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setSize(Math.max(1, w), Math.max(1, h), false);
    this.camera.aspect = Math.max(1, w) / Math.max(1, h);
    this.frame();
  }

  /** Shows a light copy (its bytes or address), a mesh or, with `splat`, a splat scan; null clears it. */
  async show(light: ArrayBuffer | string | null, turn = 0, splat: SplatLook | null = null) {
    const ticket = ++this.ticket;
    this.turn = turn;
    if (!light) return this.put(null);
    const group = splat ? await this.loadSplat(light, splat) : await loadLight(light);
    if (ticket !== this.ticket) return this.drop(group);
    const size = splat ? new THREE.Vector3(splat.size[0], splat.size[2], splat.size[1]) : new THREE.Box3().setFromObject(group).getSize(new THREE.Vector3());
    const p = readTheme(this.host).palette;
    if (!splat) dress(group, { bg: p.bg, accent: p.accent }, size.y);
    this.put(group);
    // Framed so the whole of it fits as it turns, seen from a little above (a room's from higher, to see in).
    const r = Math.max(0.2, Math.hypot(size.x, size.z) / 2);
    this.disc.scale.setScalar(r * 1.25);
    const fit = Math.max(r, size.y * 0.75) * 1.15;
    const dist = fit / Math.tan((this.camera.fov * Math.PI) / 360);
    const up = splat?.ceiling ? 0.75 : 0.38;
    this.camera.position.set(0, size.y * 0.5 + dist * Math.sin(up), dist * Math.cos(up));
    this.camera.lookAt(0, size.y * 0.42, 0);
    this.camera.near = dist / 20;
    this.camera.far = dist * 6;
    this.camera.updateProjectionMatrix();
    this.shown = 0;
    this.frame();
  }

  /** Turns it to show its front this far round (radians). */
  setTurn(turn: number) {
    this.turn = turn;
    this.frame();
  }

  /** A splat scan in a group, with a room's ceiling cut away. */
  private async loadSplat(light: ArrayBuffer | string, look: SplatLook): Promise<THREE.Group> {
    const spark = await (this.spark ??= import("@sparkjsdev/spark"));
    if (!this.sparkRenderer) {
      this.sparkRenderer = new spark.SparkRenderer({ renderer: this.renderer, onDirty: () => this.frame() });
      this.scene.add(this.sparkRenderer);
    }
    // Spark takes the bytes it's given: a preview's are copied.
    const bytes = typeof light === "string" ? await fetch(light).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status))))) : light.slice(0);
    const mesh = new spark.SplatMesh({ fileBytes: new Uint8Array(bytes), fileName: "light.spz" });
    await mesh.initialized;
    const group = new THREE.Group();
    group.userData.splat = mesh;
    group.add(mesh);
    if (look.ceiling) {
      const cut = new spark.SplatEdit({ rgbaBlendMode: spark.SplatEditRgbaBlendMode.MULTIPLY, softEdge: 0.1 });
      const plane = new spark.SplatEditSdf({ type: spark.SplatEditSdfType.PLANE, opacity: 0 });
      // A plane hides what's on its back: above the cut, here.
      plane.position.y = Math.max(1.6, look.ceiling - 0.2);
      plane.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, -1, 0));
      cut.add(plane);
      group.add(cut);
    }
    return group;
  }

  private drop(group: THREE.Group) {
    const splat = group.userData.splat as { dispose(): void } | undefined;
    if (splat) splat.dispose();
    else disposeModel(group);
  }

  private put(group: THREE.Group | null) {
    if (this.model) {
      this.scene.remove(this.model);
      this.drop(this.model);
    }
    this.model = group;
    if (group) this.scene.add(group);
    this.frame();
  }

  private frame() {
    if (!this.raf) this.raf = requestAnimationFrame((t) => this.tick(t));
  }

  private tick(now: number) {
    this.raf = 0;
    const dt = Math.min(0.05, this.last ? (now - this.last) / 1000 : 1 / 60);
    this.last = now;
    // Swings gently either side of its front, so you see what will face the room.
    if (!this.still) this.spin += dt;
    const swing = this.still ? 0.5 : Math.sin(this.spin * 0.6) * 0.75;
    if (this.model) {
      this.model.rotation.y = -this.turn + swing;
      this.shown = this.still ? 1 : Math.min(1, this.shown + dt / 1.1);
      const splat = this.model.userData.splat as { opacity: number } | undefined;
      if (splat) splat.opacity = 1 - (1 - this.shown) ** 3;
      this.model.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.ShaderMaterial | undefined;
        if (m?.uniforms?.uReveal) m.uniforms.uReveal.value = 1 - (1 - this.shown) ** 3;
      });
    }
    this.renderer.render(this.scene, this.camera);
    if (this.model && !this.still) this.frame();
    else this.last = 0;
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.ticket++;
    this.put(null);
    this.disc.geometry.dispose();
    (this.disc.material as THREE.Material).dispose();
    this.sparkRenderer?.dispose();
    this.renderer.dispose();
  }
}
