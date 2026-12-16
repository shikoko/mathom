// Stand-ins for the preview's 3D maker: an armchair made of a few blocks,
// as a GLB that faces +X and is about a unit tall (as a model made from a
// photo comes back, before it's sized), and a photo of one, drawn.

import * as THREE from "three";

let glb: Promise<ArrayBuffer> | null = null;

/** The stand-in armchair, as a GLB. */
export function standInArmchair(): Promise<ArrayBuffer> {
  glb ??= (async () => {
    const { GLTFExporter } = await import("three/examples/jsm/exporters/GLTFExporter.js");
    const scene = new THREE.Scene();
    const cloth = new THREE.MeshBasicMaterial({ color: 0xd9a21b });
    const wood = new THREE.MeshBasicMaterial({ color: 0x8a5a2b });
    // [middle x, y, z], [size x, y, z]: its front is +X, its width along Z.
    const blocks: [number[], number[], THREE.Material][] = [
      [[0.02, -0.12, 0], [0.5, 0.14, 0.5], cloth],
      [[-0.22, 0.12, 0], [0.12, 0.62, 0.56], cloth],
      [[0.0, -0.02, -0.25], [0.44, 0.2, 0.08], cloth],
      [[0.0, -0.02, 0.25], [0.44, 0.2, 0.08], cloth],
    ];
    for (const [x, z] of [
      [0.18, 0.2],
      [0.18, -0.2],
      [-0.2, 0.2],
      [-0.2, -0.2],
    ])
      blocks.push([[x, -0.32, z], [0.04, 0.22, 0.04], wood]);
    for (const [at, size, m] of blocks) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(size[0], size[1], size[2]), m);
      mesh.position.set(at[0], at[1], at[2]);
      scene.add(mesh);
    }
    return (await new GLTFExporter().parseAsync(scene, { binary: true })) as ArrayBuffer;
  })();
  return glb;
}

let photo: Promise<string> | null = null;

/** A photo of it, as a shop has: on white, from the front. */
export function armchairPhoto(): Promise<string> {
  photo ??= new Promise((resolve) => {
    const c = document.createElement("canvas");
    [c.width, c.height] = [480, 480];
    const g = c.getContext("2d")!;
    g.fillStyle = "#f4f2ee";
    g.fillRect(0, 0, 480, 480);
    g.fillStyle = "#e6e2da";
    g.beginPath();
    g.ellipse(240, 410, 150, 18, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#8a5a2b";
    for (const x of [150, 320]) g.fillRect(x, 330, 12, 80);
    g.fillStyle = "#d9a21b";
    g.beginPath();
    g.roundRect(150, 90, 180, 200, 40);
    g.fill();
    g.fillStyle = "#c99316";
    g.beginPath();
    g.roundRect(120, 250, 240, 90, 24);
    g.fill();
    g.beginPath();
    g.roundRect(105, 200, 50, 130, 20);
    g.roundRect(325, 200, 50, 130, 20);
    g.fill();
    c.toBlob((b) => resolve(b ? URL.createObjectURL(b) : ""), "image/jpeg", 0.9);
  });
  return photo;
}
