// The house's shaders. Colours are the theme's sRGB values as they are, so
// the canvas matches the CSS around it. Every room carries its index (aRoom)
// and its own colour, if it has one (aTint, with how much in w). One room can
// be on its own (uSolo), with the rest sinking and fading (uOthers 1 to 0).
// A room whose scan stands in for it is hidden by a texel of its own in
// uHidden: green how far its mesh scan does (its floor, walls and sides go),
// blue how far its splat scan does (its walls go); uRoomHide picks which
// count for a mesh.

import { WALL } from "./geometry";

const COMMON_VERT = /* glsl */ `
  attribute float aRoom;
  attribute vec4 aTint;
  uniform float uSolo, uOthers;
  uniform sampler2D uHidden;
  uniform float uHiddenSize;
  uniform vec2 uRoomHide;
  varying float vRoom;
  varying float vOther;
  varying vec4 vTint;
  varying vec3 vLocal;
  varying float vModelled;
  float otherRoom() { return step(-0.5, uSolo) * step(0.5, abs(aRoom - uSolo)); }
  float sink(inout vec3 p) {
    float other = otherRoom();
    p.y -= other * (1.0 - uOthers) * 24.0;
    vRoom = aRoom;
    vOther = other;
    vTint = aTint;
    vLocal = position;
    vModelled = min(1.0, dot(texture2D(uHidden, vec2((aRoom + 0.5) / uHiddenSize, 0.5)).gb, uRoomHide));
    return other;
  }
`;

const COMMON_FRAG = /* glsl */ `
  uniform vec3 uBg;
  uniform float uLit, uHot, uDim, uFade, uOthers;
  varying float vRoom;
  varying float vOther;
  varying vec4 vTint;
  varying vec3 vLocal;
  varying float vModelled;
  float isRoom(float index) { return 1.0 - step(0.5, abs(vRoom - index)); }
  // A room whose scan stands in for its floor and walls.
  float modelled() { return vModelled; }
  vec4 finish(vec3 c) {
    c = mix(c, uBg, uDim);
    float a = uFade * mix(1.0, uOthers, vOther);
    if (a < 0.01) discard;
    return vec4(c, a);
  }
`;

export const FLOOR_VERT = /* glsl */ `
  ${COMMON_VERT}
  attribute float aKind;
  attribute float aZone;
  varying float vKind;
  varying float vZone;
  void main() {
    vec3 p = position;
    sink(p);
    vKind = aKind;
    vZone = aZone;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

export const FLOOR_FRAG = /* glsl */ `
  ${COMMON_FRAG}
  uniform vec3 uTile, uHover, uDot, uAccent, uAccentFloor;
  uniform float uLitAmt, uHotZone;
  varying float vKind;
  varying float vZone;
  void main() {
    float lit = isRoom(uLit) * uLitAmt;
    float hot = isRoom(uHot) * (1.0 - lit);
    // Kinds: 0 a room's floor, 1 a zone's panel, 2 the line round a zone.
    float edge = step(1.5, vKind);
    float zone = step(0.5, vKind) * (1.0 - edge);
    float hotZone = (1.0 - step(0.5, abs(vZone - uHotZone))) * step(-0.5, vZone);
    // A coloured room: its colour mixed into the tile, a little more on hover.
    vec3 tile = mix(uTile, vTint.rgb, 0.12 * vTint.a);
    vec3 hover = mix(uHover, vTint.rgb, 0.18 * vTint.a);
    vec3 base = mix(tile, hover, hot);
    // Zones are panels a tone darker; in the lit room, an accent tint.
    base = mix(base, mix(base, uBg, 0.45), zone);
    base = mix(base, uAccentFloor, lit * (0.55 + 0.45 * zone));
    // A zone's name pointed at lights its panel.
    base = mix(base, uAccentFloor, hotZone * zone * 0.8);
    // The line round a zone: the dots' colour, the accent in a lit room.
    vec3 line = mix(mix(uTile, uDot, 0.85), uAccent, max(isRoom(uLit) * 0.55, hotZone));
    base = mix(base, line, edge);
    // The plan's dot grid, on the 10-unit snap.
    vec2 g = mod(vLocal.xz + 5.0, 10.0) - 5.0;
    float d = length(g);
    float aa = fwidth(d) * 0.8;
    float dotv = 1.0 - smoothstep(1.9 - aa, 1.9 + aa, d);
    vec3 dotc = mix(uDot, mix(uTile, vTint.rgb, 0.45), vTint.a);
    dotc = mix(dotc, uAccent, lit * 0.55);
    vec4 o = finish(mix(base, dotc, dotv * (1.0 - 0.3 * zone) * (1.0 - edge)));
    // Under a room's model only the lines round its zones stay.
    o.a *= 1.0 - modelled() * (1.0 - edge);
    if (o.a < 0.01) discard;
    gl_FragColor = o;
  }
`;

export const SIDE_VERT = /* glsl */ `
  ${COMMON_VERT}
  attribute float aKind;
  uniform float uGrow, uGrowRest, uFloorY;
  varying vec3 vN;
  varying float vUp;
  varying float vKind;
  varying float vHide;
  void main() {
    // Pieces drawn as their models instead: one texel each, by piece index (red).
    vHide = texture2D(uHidden, vec2((aKind + 0.5) / uHiddenSize, 0.5)).r;
    vec3 p = position;
    // Furniture grows up from the floor as its room opens.
    p.y = uFloorY + (p.y - uFloorY) * mix(uGrow, uGrowRest, otherRoom());
    sink(p);
    vN = normalize(normalMatrix * normal);
    vUp = normal.y;
    vKind = aKind;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

export const SIDE_FRAG = /* glsl */ `
  ${COMMON_FRAG}
  uniform vec3 uWall, uWallDark, uCap, uAccentWall, uAccentWallDark, uSelColor;
  uniform float uLitMix, uWallFade, uFloorY, uSel;
  varying vec3 vN;
  varying float vUp;
  varying float vKind;
  varying float vHide;
  void main() {
    // Faces turned to the left of the screen are in shade, as on the SVG house.
    float side = smoothstep(-0.25, 0.25, vN.x);
    vec3 wall = mix(uWallDark, uWall, side);
    wall = mix(wall, vTint.rgb, 0.12 * vTint.a);
    vec3 accent = mix(uAccentWallDark, uAccentWall, side);
    vec3 c = mix(wall, accent, isRoom(uLit) * uLitMix);
    float cap = step(0.5, vUp);
    c = mix(c, uCap, cap);
    // The piece of furniture pointed at.
    float sel = 1.0 - step(0.5, abs(vKind - uSel));
    c = mix(c, mix(uSelColor * 0.75, uSelColor, side), sel * 0.9);
    // Walls fade up into the dark; their top edge stays crisp.
    float up = clamp((vLocal.y - uFloorY) / ${WALL.toFixed(1)}, 0.0, 1.0);
    c = mix(c, uBg, up * uWallFade * (1.0 - cap));
    vec4 o = finish(c);
    o.a *= (1.0 - vHide) * (1.0 - modelled());
    if (o.a < 0.01) discard;
    gl_FragColor = o;
  }
`;

// Lines and boxes over a room's model, in one colour.

export const OVERLAY_VERT = /* glsl */ `
  void main() {
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export const OVERLAY_FRAG = /* glsl */ `
  uniform vec3 uColour;
  uniform float uAlpha, uFade;
  void main() {
    if (uFade < 0.01) discard;
    gl_FragColor = vec4(uColour, uAlpha * uFade);
  }
`;
