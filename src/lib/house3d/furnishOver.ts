// What's drawn over a scanned room's set while a piece is picked or moved,
// over everything, a look's splats too: the ring round the piece picked,
// and lines from the one in hand to what's round it, with their distances
// in words where they are on the canvas.

import * as THREE from "three";
import { SLAB } from "./geometry";
import type { Pose } from "./pieceBox";
import { gapLines, makeRing } from "./pieceMarks";
import { gapText, type Gap } from "./piecePose";
import type { Theme } from "./theme";

/** A distance shown while a piece is moved, where it is on the canvas. */
export interface Tag {
  x: number;
  y: number;
  text: string;
}

export class PieceOver {
  /** In the set's level's frame (its matrix is copied each frame). */
  readonly group = new THREE.Group();
  private ring: THREE.Mesh | null = null;
  private lines: THREE.LineSegments | null = null;
  private tagsAt: { at: THREE.Vector3; text: string }[] = [];

  constructor() {
    this.group.matrixAutoUpdate = false;
  }

  /** Over a level, wherever it is now. */
  follow(level: THREE.Object3D) {
    level.updateMatrixWorld(true);
    this.group.matrix.copy(level.matrixWorld);
    this.group.matrixWorldNeedsUpdate = true;
  }

  /** The ring, `r` plan units round a piece where it stands; null hides it. */
  ringAt(pose: Pose | null, r: number, theme: Theme) {
    if (!pose) {
      if (this.ring) this.ring.visible = false;
      return;
    }
    if (this.ring?.userData.r !== r) {
      this.ring?.removeFromParent();
      this.ring = makeRing(r, theme.palette);
      this.group.add(this.ring);
    }
    this.ring.position.set(pose.x, SLAB + 0.3, pose.y);
    this.ring.visible = true;
  }

  /** Lines to what's round the piece in hand, and their words; none hides them. */
  gaps(gaps: Gap[] | null, theme: Theme) {
    if (!gaps) {
      if (this.lines) this.lines.visible = false;
      this.tagsAt = [];
      return;
    }
    const y = SLAB + 0.6;
    this.lines = gapLines(gaps, y, theme.palette, this.lines);
    if (this.lines.parent !== this.group) this.group.add(this.lines);
    this.lines.visible = true;
    this.tagsAt = gaps.map((g) => ({ at: new THREE.Vector3((g.from.x + g.to.x) / 2, y, (g.from.y + g.to.y) / 2), text: gapText(g.metres) }));
  }

  /** The distances' words, where they are on a canvas `w` by `h`. */
  tags(camera: THREE.Camera, w: number, h: number): Tag[] {
    const v = new THREE.Vector3();
    return this.tagsAt.flatMap((t) => {
      v.copy(t.at).applyMatrix4(this.group.matrix).project(camera);
      return v.z > 1 ? [] : [{ x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h, text: t.text }];
    });
  }

  /** A new theme: drawn again in its colours. */
  reset() {
    for (const o of [this.ring, this.lines]) o?.removeFromParent();
    [this.ring, this.lines] = [null, null];
  }
}
