// A piece in a scanned room with a model of its own (made from the shop's
// photo, or scanned by itself) stands in the room as that model, in place of
// the piece the room's scan has, which is lifted out and hidden (furnish.ts).
// In the house it's drawn as the room's shape is, from afar too; in the
// room's look it stands among the splats, in their scene, so they hide it
// where they're in front of it.

import * as THREE from "three";
import type * as Light from "../models/light";
import { SLAB } from "./geometry";
import type { Pose } from "./pieceBox";
import { METRE } from "./set";

/** Where a model stands in a look's frame: the scan's own metres, on its floor. */
export interface InLook {
  frame: THREE.Group;
  fade: number;
  x: number;
  z: number;
  angle: number;
}

interface StandIn {
  url: string;
  height: number;
  group: THREE.Group | null;
  mats: THREE.ShaderMaterial[];
  /** Its copy in the look's scene, drawn solid so the splats meet it. */
  inLook: THREE.Group | null;
  lookMats: THREE.ShaderMaterial[];
}

/** A model faces its own +Z; a piece stood at `angle` faces away from (-sin, cos), its back (as the house's pieces stand). */
const facing = (angle: number) => Math.PI - angle;

export interface StandInHost {
  colours(): Light.ModelColours;
  invalidate(): void;
}

export class StandIns {
  private all = new Map<string, StandIn>();
  /** The drawing code for models, loaded the first time one's wanted (the house may not have yet, in a room with only a look). */
  private light: Promise<typeof Light> | null = null;
  private lit: typeof Light | null = null;

  constructor(private host: StandInHost) {}

  /** The models wanted now, by piece (their light copy, and tall in metres): new ones load, the rest go. */
  want(models: Map<string, { url: string; height: number }>) {
    for (const [pin, s] of this.all) if (models.get(pin)?.url !== s.url) this.drop(pin);
    for (const [pin, m] of models) {
      if (this.all.has(pin)) continue;
      const s: StandIn = { ...m, group: null, mats: [], inLook: null, lookMats: [] };
      this.all.set(pin, s);
      void this.load(pin, s);
    }
  }

  /** Its model has loaded, to stand in for it. */
  ready(pin: string): boolean {
    return !!this.all.get(pin)?.group;
  }

  private async load(pin: string, s: StandIn) {
    try {
      this.light ??= import("../models/light").then((m) => (this.lit = m));
      const light = await this.light;
      const group = await light.loadLight(s.url);
      if (this.all.get(pin) !== s) return light.disposeModel(group);
      s.mats = light.dress(group, this.host.colours(), s.height);
      group.userData.pin = pin;
      s.group = group;
      this.host.invalidate();
    } catch {
      // It stays the piece the scan has, as its blocks would.
      this.all.delete(pin);
    }
  }

  /**
   * Stands a piece's model where it is: in the house on `parent` (`shown`
   * as the room's shape is, cut and faded as `like`, its materials, are),
   * and in the look's `frame` at x, z and angle in the scan's own metres
   * when the look shows. False when it isn't loaded.
   */
  stand(pin: string, parent: THREE.Object3D, pose: Pose, turn: number, shown: boolean, like: Record<string, THREE.IUniform> | null, picked: boolean, look: InLook | null): boolean {
    const s = this.all.get(pin);
    if (!s?.group) return false;
    const g = s.group;
    if (g.parent !== parent) parent.add(g);
    g.position.set(pose.x, SLAB, pose.y);
    g.rotation.set(0, facing(pose.angle + turn), 0);
    g.scale.setScalar(METRE);
    g.visible = shown;
    for (const m of s.mats) {
      for (const k of ["uFade", "uDim", "uHeight", "uReveal"]) if (like?.[k]) m.uniforms[k].value = like[k].value;
      m.uniforms.uSel.value = picked ? 1 : 0;
    }
    if (look && !s.inLook) [s.inLook, s.lookMats] = solidCopy(g);
    if (s.inLook) {
      if (look && s.inLook.parent !== look.frame) look.frame.add(s.inLook);
      s.inLook.visible = !!look && look.fade > 0.01;
      if (look) {
        s.inLook.position.set(look.x, 0, look.z);
        s.inLook.rotation.set(0, facing(look.angle + turn), 0);
        s.inLook.scale.setScalar(1);
        // It comes in from the floor up as the look does.
        for (const m of s.lookMats) [m.uniforms.uSel.value, m.uniforms.uReveal.value] = [picked ? 1 : 0, look.fade];
      }
    }
    return true;
  }

  /** Off the levels and looks before they're built again. */
  detach() {
    for (const s of this.all.values()) for (const g of [s.group, s.inLook]) g?.removeFromParent();
  }

  /** A new theme's colours, on the models already drawn. */
  recolour() {
    const { bg, accent } = this.host.colours();
    for (const s of this.all.values())
      for (const m of [...s.mats, ...s.lookMats]) [m.uniforms.uBg.value, m.uniforms.uAccent.value] = [bg, accent];
  }

  private drop(pin: string) {
    const s = this.all.get(pin);
    this.all.delete(pin);
    if (!s) return;
    s.inLook?.removeFromParent();
    for (const m of s.lookMats) m.dispose();
    if (s.group) {
      s.group.removeFromParent();
      this.lit?.disposeModel(s.group);
    }
  }

  dispose() {
    for (const pin of [...this.all.keys()]) this.drop(pin);
  }
}

/** A copy of a model sharing its shapes and pictures, drawn solid: the look's splats are drawn after what's solid, so they meet it. */
function solidCopy(group: THREE.Group): [THREE.Group, THREE.ShaderMaterial[]] {
  const copy = group.clone();
  const mats: THREE.ShaderMaterial[] = [];
  copy.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const from = mesh.material as THREE.ShaderMaterial;
    // Its own fade, cut and the like: the house's copy is cut low from afar.
    const own = { uFade: { value: 1 }, uSel: { value: 0 }, uDim: { value: 0 }, uReveal: { value: 1 }, uHeight: { value: 2.6 } };
    const m = new THREE.ShaderMaterial({ vertexShader: from.vertexShader, fragmentShader: from.fragmentShader, uniforms: { ...from.uniforms, ...own }, vertexColors: from.vertexColors, side: from.side, transparent: false });
    mesh.material = m;
    mats.push(m);
  });
  return [copy, mats];
}
