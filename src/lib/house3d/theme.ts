// The theme's colours for the 3D house and the model panel, read from the page.

import * as THREE from "three";

export interface Palette {
  bg: THREE.Vector3;
  tile: THREE.Vector3;
  tileHover: THREE.Vector3;
  tileWall: THREE.Vector3;
  tileWallDark: THREE.Vector3;
  tileDot: THREE.Vector3;
  accent: THREE.Vector3;
  accentFloor: THREE.Vector3;
  accentWall: THREE.Vector3;
  accentWallDark: THREE.Vector3;
  pin: THREE.Vector3;
  text2: THREE.Vector3;
}

export interface Theme {
  palette: Palette;
  /** Any CSS colour, as the page shows it over the background. */
  colour: (css: string) => THREE.Vector3;
}

/** The theme's colours, as the browser works them out (tokens may be color-mix()). */
export function readTheme(host: HTMLElement): Theme {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const resolve = (css: string) => {
    const probe = document.createElement("span");
    probe.style.color = css;
    host.appendChild(probe);
    const out = getComputedStyle(probe).color;
    probe.remove();
    return out;
  };
  const bg = resolve("var(--bg)");
  const colour = (css: string) => {
    // Painted over the background, so see-through colours come out as they look.
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 1, 1);
    ctx.fillStyle = resolve(css);
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
    return new THREE.Vector3(r / 255, g / 255, b / 255);
  };
  const token = (name: string) => colour(`var(--${name})`);
  return {
    colour,
    palette: {
      bg: token("bg"),
      tile: token("tile"),
      tileHover: token("tile-hover"),
      tileWall: token("tile-wall"),
      tileWallDark: token("tile-wall-dark"),
      tileDot: token("tile-dot"),
      accent: token("accent"),
      accentFloor: token("accent-floor"),
      accentWall: token("accent-wall"),
      accentWallDark: token("accent-wall-dark"),
      pin: token("pin"),
      text2: token("text-2"),
    },
  };
}
