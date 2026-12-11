// GLSL for the P0 pencil renderer (WebGL2 / GLSL ES 3.00).
//
// Two passes, Brushwild-style:
//   1. WORLD (at a reduced, adaptive resolution): raymarch the terrain heightfield, the props (trees,
//      rocks) and the hero, all as distance fields. It draws no picture; it writes, per pixel, WHAT is
//      there (material), HOW lit it is, how far, and its normal — into two RGBA8 targets.
//   2. COMPOSITE (full resolution): paper, pencil hatching laid in "paper coordinates", a second deeper
//      pencil for shade, bare paper for light, sepia ink contours for scenery and bold dark ones for the
//      figure. Strokes re-lay six times a second ("boil"); far away, less is laid until the page is blank.

export const FULLSCREEN_VS = /* glsl */ `#version 300 es
// one triangle covering the screen; no array constructor (some phone GPU drivers reject them)
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  gl_Position = vec4(p, 0.0, 1.0);
}
`;

export const WORLD_FS = /* glsl */ `#version 300 es
precision highp float;
precision highp int;

uniform sampler2D uHeight;   // R8, filtered: normalised height per tile centre
uniform sampler2D uTiles;    // RGBA8, texelFetch: material, prop*16+size, offX, offY
uniform float uSize;         // tiles per side
uniform float uHScale;       // height range in units
uniform float uSea;          // normalised sea level
uniform vec2 uRes;           // render-target size, px
uniform vec3 uCamPos, uCamRight, uCamUp, uCamFwd;
uniform float uTanHalfFov;
uniform vec3 uHero;          // hero feet, world (x, height, y)
uniform float uHeroYaw;
uniform float uWalk;         // walk phase, radians (stepped on twos on the CPU)
uniform float uSwing;        // attack swing 0..1
uniform int uSteps;
uniform int uShadows;
uniform vec3 uSun;
// P1: other fighters, projectiles and ground marks (telegraphs, landed hits)
uniform vec4 uActor[8];      // x, height, y, yaw
uniform vec4 uActorInfo[8];  // kind (1 dummy, 2 turret), hit flash 0..1, -, -
uniform int uActorCount;
uniform vec4 uShot[16];      // x, height, y, radius
uniform int uShotCount;
uniform vec4 uArrow[16];     // x, tip height, y, scale (arrow rain)
uniform float uArrowMat[16]; // material id per arrow (its colour)
uniform int uArrowCount;
uniform vec4 uFly[4];        // tip x, tip height, tip y, scale (piercing shot in flight)
uniform vec2 uFlyDir[4];     // unit heading on the ground (x, y)
uniform int uFlyCount;
uniform vec4 uMark[8];       // x, y, radius, kind (0 telegraph, 1 hit flash)
uniform int uMarkCount;
uniform float uHeroFlash;

layout(location = 0) out vec4 outA; // material/255, light, depth hi, depth lo
layout(location = 1) out vec4 outB; // normal*0.5+0.5, object (0 sky, .33 ground, .66 prop, 1 hero)

const float MAX_DIST = 140.0;

float terrainH(vec2 xz) {
  vec2 uv = xz / uSize;
  float h = texture(uHeight, uv).r;
  return max(h, uSea) * uHScale;
}

float hash12(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1, 0)), f.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), f.x), f.y);
}

float tileHeight(ivec2 c) {
  return max(texelFetch(uHeight, c, 0).r, uSea) * uHScale;
}

float sdCapsule(vec3 p, vec3 a, vec3 b, float r) {
  vec3 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h) - r;
}
float sdBox(vec3 p, vec3 b) {
  vec3 q = abs(p) - b;
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0);
}
float sdRoundBox(vec3 p, vec3 b, float r) { return sdBox(p, b - r) - r; }
float sdEllipsoid(vec3 p, vec3 r) {
  float k0 = length(p / r);
  float k1 = length(p / (r * r));
  return k0 * (k0 - 1.0) / k1;
}
float sdCappedCone(vec3 p, float h, float r1, float r2) {
  vec2 q = vec2(length(p.xz), p.y);
  vec2 k1 = vec2(r2, h);
  vec2 k2 = vec2(r2 - r1, 2.0 * h);
  vec2 ca = vec2(q.x - min(q.x, (q.y < 0.0) ? r1 : r2), abs(q.y) - h);
  vec2 cb = q - k1 + k2 * clamp(dot(k1 - q, k2) / dot(k2, k2), 0.0, 1.0);
  float sg = (cb.x < 0.0 && ca.y < 0.0) ? -1.0 : 1.0;
  return sg * sqrt(min(dot(ca, ca), dot(cb, cb)));
}
float smin(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}

// Props in the 2x2 tiles nearest p. Returns (distance, material).
vec2 props(vec3 p) {
  vec2 best = vec2(1e5, 0.0);
  ivec2 base = ivec2(floor(p.xz - 0.5));
  for (int j = 0; j < 2; j++) {
    for (int i = 0; i < 2; i++) {
      ivec2 c = base + ivec2(i, j);
      if (c.x < 0 || c.y < 0 || c.x >= int(uSize) || c.y >= int(uSize)) continue;
      vec4 t = texelFetch(uTiles, c, 0);
      int packed = int(t.g * 255.0 + 0.5);
      int kind = packed / 16;
      if (kind == 0) continue;
      float s = 0.7 + float(packed - kind * 16) / 15.0 * 0.6;
      vec2 off = (t.ba - 0.5) * 0.6;
      vec3 o = vec3(vec2(c) + 0.5 + off, 0.0).xzy;
      o.y = tileHeight(c);
      vec3 q = p - o;
      if (kind == 1) {          // broadleaf tree
        float trunk = sdCapsule(q, vec3(0.0), vec3(0.0, 0.95 * s, 0.0), 0.07 * s);
        float crown = sdEllipsoid(q - vec3(0.0, 1.15 * s, 0.0), vec3(0.42, 0.5, 0.42) * s);
        crown = smin(crown, sdEllipsoid(q - vec3(0.06, 1.6 * s, -0.04), vec3(0.28, 0.34, 0.28) * s), 0.12 * s);
        if (trunk < best.x) best = vec2(trunk, 16.0);
        if (crown < best.x) best = vec2(crown, 17.0);
      } else if (kind == 2) {   // boulder
        float r = sdEllipsoid(q - vec3(0.0, 0.08 * s, 0.0), vec3(0.42, 0.28, 0.36) * s);
        if (r < best.x) best = vec2(r, 18.0);
      } else if (kind == 3) {   // pine: three stacked cones on a short trunk
        float trunk = sdCapsule(q, vec3(0.0), vec3(0.0, 0.5 * s, 0.0), 0.06 * s);
        float c1 = sdCappedCone(q - vec3(0.0, 0.75 * s, 0.0), 0.32 * s, 0.42 * s, 0.12 * s);
        float c2 = sdCappedCone(q - vec3(0.0, 1.15 * s, 0.0), 0.3 * s, 0.32 * s, 0.08 * s);
        float c3 = sdCappedCone(q - vec3(0.0, 1.52 * s, 0.0), 0.26 * s, 0.22 * s, 0.0);
        float crown = min(c1, min(c2, c3));
        if (trunk < best.x) best = vec2(trunk, 16.0);
        if (crown < best.x) best = vec2(crown, 20.0);
      } else if (kind == 4) {   // bush
        float b = sdEllipsoid(q - vec3(0.0, 0.18 * s, 0.0), vec3(0.34, 0.24, 0.32) * s);
        b = smin(b, sdEllipsoid(q - vec3(0.15, 0.24 * s, 0.08), vec3(0.2, 0.18, 0.2) * s), 0.08);
        if (b < best.x) best = vec2(b, 19.0);
      } else if (kind == 5) {   // a clump of flowers
        float f = length(q - vec3(0.0, 0.12, 0.0)) - 0.07 * s;
        f = min(f, length(q - vec3(0.16, 0.09, 0.1)) - 0.06 * s);
        f = min(f, length(q - vec3(-0.12, 0.1, -0.12)) - 0.065 * s);
        if (f < best.x) best = vec2(f, 21.0);
      } else {                  // ruin: a weathered standing stone
        float tilt = (s - 1.0) * 0.6;
        vec3 r = q;
        r.xy = mat2(cos(tilt), sin(tilt), -sin(tilt), cos(tilt)) * r.xy;
        float st = sdRoundBox(r - vec3(0.0, 0.55 * s, 0.0), vec3(0.17, 0.55 * s, 0.14), 0.04);
        if (st < best.x) best = vec2(st, 22.0);
      }
    }
  }
  return best;
}

// The hero: a knight built from capsules, boxes and spheres. Returns (distance, material).
vec2 hero(vec3 p) {
  vec3 q = p - uHero;
  float bound = length(q - vec3(0.0, 0.8, 0.0)) - 1.3;
  if (bound > 0.3) return vec2(bound, 0.0);
  float c = cos(uHeroYaw), s = sin(uHeroYaw);
  q.xz = mat2(c, s, -s, c) * q.xz; // into the hero's frame: +z forward
  vec2 r = vec2(1e5, 0.0);
  float sw = sin(uWalk) * 0.28;
  // legs (leather)
  float legs = min(
    sdCapsule(q, vec3(-0.11, 0.72, 0.0), vec3(-0.11, 0.08, sw), 0.075),
    sdCapsule(q, vec3(0.11, 0.72, 0.0), vec3(0.11, 0.08, -sw), 0.075));
  if (legs < r.x) r = vec2(legs, 27.0);
  // tunic
  float body = sdRoundBox(q - vec3(0.0, 1.0, 0.0), vec3(0.21, 0.3, 0.13), 0.08);
  float skirt = sdRoundBox(q - vec3(0.0, 0.72, 0.0), vec3(0.23, 0.08, 0.15), 0.05);
  body = smin(body, skirt, 0.06);
  if (body < r.x) r = vec2(body, 24.0);
  // helmet + face
  float helm = length(q - vec3(0.0, 1.45, 0.0)) - 0.17;
  if (helm < r.x) r = vec2(helm, 25.0);
  float face = length(q - vec3(0.0, 1.42, 0.09)) - 0.11;
  if (face < r.x) r = vec2(face, 26.0);
  // plume: the bright accent
  float plume = sdCapsule(q, vec3(0.0, 1.6, -0.02), vec3(0.0, 1.66, -0.2), 0.05);
  if (plume < r.x) r = vec2(plume, 28.0);
  // arms: left holds the shield, right swings the sword
  float armL = sdCapsule(q, vec3(-0.3, 1.22, 0.0), vec3(-0.34, 0.9, 0.08 - sw * 0.5), 0.06);
  float a = uSwing * 2.6 - 0.5;               // sword arm: raised behind → swept forward
  vec3 hand = vec3(0.32, 1.22, 0.0) + vec3(0.06, -0.32 * cos(a), 0.32 * sin(a));
  float armR = sdCapsule(q, vec3(0.3, 1.22, 0.0), hand, 0.06);
  float arms = min(armL, armR);
  if (arms < r.x) r = vec2(arms, 25.0);
  float shield = sdRoundBox(q - vec3(-0.4, 0.98, 0.12), vec3(0.03, 0.22, 0.17), 0.03);
  if (shield < r.x) r = vec2(shield, 24.0);
  vec3 dir = normalize(vec3(0.0, cos(a + 0.9), sin(a + 0.9)));
  float blade = sdCapsule(q, hand + dir * 0.08, hand + dir * 0.78, 0.028);
  if (blade < r.x) r = vec2(blade, 25.0);
  float hilt = sdCapsule(q, hand - dir * 0.06, hand + dir * 0.06, 0.045);
  if (hilt < r.x) r = vec2(hilt, 28.0);
  return r;
}

// A straw training dummy on a post, or a stone turret with a glowing eye. Local frame: feet at origin.
vec2 actor(vec3 p, int i) {
  vec3 q = p - uActor[i].xyz;
  float bound = length(q - vec3(0.0, 0.8, 0.0)) - 1.2;
  if (bound > 0.3) return vec2(bound, 0.0);
  float c = cos(uActor[i].w), s = sin(uActor[i].w);
  q.xz = mat2(c, s, -s, c) * q.xz;
  vec2 r = vec2(1e5, 0.0);
  float kind = uActorInfo[i].x;
  if (kind < 1.5) {
    float post = sdCapsule(q, vec3(0.0), vec3(0.0, 1.1, 0.0), 0.05);
    float bar = sdCapsule(q, vec3(-0.42, 1.05, 0.0), vec3(0.42, 1.05, 0.0), 0.045);
    float wood = min(post, bar);
    if (wood < r.x) r = vec2(wood, 16.0);
    float sack = sdEllipsoid(q - vec3(0.0, 0.92, 0.0), vec3(0.26, 0.34, 0.2));
    float head = length(q - vec3(0.0, 1.42, 0.0)) - 0.16;
    float straw = smin(sack, head, 0.05);
    if (straw < r.x) r = vec2(straw, 32.0);
  } else {
    float base = sdRoundBox(q - vec3(0.0, 0.35, 0.0), vec3(0.32, 0.35, 0.32), 0.06);
    float neck = sdCapsule(q, vec3(0.0, 0.7, 0.0), vec3(0.0, 1.05, 0.0), 0.16);
    float stone = smin(base, neck, 0.08);
    if (stone < r.x) r = vec2(stone, 22.0);
    float eye = length(q - vec3(0.0, 1.18, 0.12)) - 0.14;
    if (eye < r.x) r = vec2(eye, 33.0);
  }
  if (uActorInfo[i].y > 0.5) r.y = 29.0;
  return r;
}

// An arrow standing point-down: a barbed head at the tip, a thin shaft, fletching at the top.
// a = (x, tip height, y, scale); the arrow is 14 scale units long.
float arrowDist(vec3 p, vec4 a) {
  vec3 q = p - a.xyz;
  float s = a.w;
  float len = s * 14.0;
  float lat = length(q.xz);
  // cheap lower bound so far-away pixels skip the detailed shape
  float bound = max(lat - s * 2.5, max(-q.y, q.y - len)) ;
  if (bound > 0.4) return bound;
  float ty = clamp(q.y, 0.0, len);
  float rad = s * 0.45;
  if (ty < s * 4.0) rad = s * 0.1 + (ty / (s * 4.0)) * s * 1.9;
  if (ty > len - s * 3.0) rad = s * 1.5;
  return (length(vec2(lat, q.y - ty)) - rad) * 0.8;
}

// A piercing shot in flight: the same arrow lying along its heading, tip first, with a thin speed streak
// trailing behind the fletching. a = (tip x, tip height, tip y, scale). Returns (distance, material).
vec2 flyArrowDist(vec3 p, vec4 a, vec2 dir) {
  vec3 q = p - a.xyz;
  float s = a.w;
  float len = s * 14.0;
  float streak = s * 12.0;
  float along = -dot(q.xz, dir);
  float lat = length(vec2(q.x * dir.y - q.z * dir.x, q.y));
  float bound = max(lat - s * 2.5, max(-along, along - len - streak));
  if (bound > 0.4) return vec2(bound, 33.0);
  float ty = clamp(along, 0.0, len);
  float rad = s * 0.45;
  if (ty < s * 4.0) rad = s * 0.1 + (ty / (s * 4.0)) * s * 1.9;
  if (ty > len - s * 3.0) rad = s * 1.5;
  float body = (length(vec2(lat, along - ty)) - rad) * 0.8;
  float ts = clamp(along - len, 0.0, streak);
  float trail = length(vec2(lat, along - len - ts)) - s * 0.3 * (1.0 - ts / streak);
  return body < trail ? vec2(body, 33.0) : vec2(trail, 29.0);
}

// Whole scene. Returns (distance, material). The heightfield part is not a true distance, so it is
// scaled down to keep the march from stepping through hills.
vec2 scene(vec3 p, out float obj) {
  float th = terrainH(p.xz);
  float dT = (p.y - th) * 0.55;
  vec2 r = vec2(dT, -1.0);
  obj = 0.33;
  if (p.y < th + 2.4) {
    vec2 pr = props(p);
    if (pr.x < r.x) { r = pr; obj = 0.66; }
  }
  vec2 h = hero(p);
  if (uHeroFlash > 0.5 && h.x < 0.3) h.y = 29.0;
  if (h.x < r.x) { r = h; obj = 1.0; }
  for (int i = 0; i < 8; i++) {
    if (i >= uActorCount) break;
    vec2 a = actor(p, i);
    if (a.x < r.x) { r = a; obj = 0.95; }
  }
  for (int i = 0; i < 16; i++) {
    if (i >= uShotCount) break;
    float d = length(p - uShot[i].xyz) - uShot[i].w;
    if (d < r.x) { r = vec2(d, 31.0); obj = 1.0; }
  }
  for (int i = 0; i < 16; i++) {
    if (i >= uArrowCount) break;
    float d = arrowDist(p, uArrow[i]);
    if (d < r.x) { r = vec2(d, uArrowMat[i]); obj = 1.0; }
  }
  for (int i = 0; i < 4; i++) {
    if (i >= uFlyCount) break;
    vec2 f = flyArrowDist(p, uFly[i], uFlyDir[i]);
    if (f.x < r.x) { r = f; obj = 1.0; }
  }
  return r;
}

float sceneDist(vec3 p) { float o; return scene(p, o).x; }

vec3 sceneNormal(vec3 p, float t) {
  float e = 0.0015 * max(1.0, t * 0.5);
  vec2 k = vec2(1.0, -1.0);
  return normalize(k.xyy * sceneDist(p + k.xyy * e) + k.yyx * sceneDist(p + k.yyx * e) +
                   k.yxy * sceneDist(p + k.yxy * e) + k.xxx * sceneDist(p + k.xxx * e));
}

vec3 terrainNormal(vec2 xz) {
  float e = 0.35;
  float hx = terrainH(xz + vec2(e, 0.0)) - terrainH(xz - vec2(e, 0.0));
  float hz = terrainH(xz + vec2(0.0, e)) - terrainH(xz - vec2(0.0, e));
  return normalize(vec3(-hx, 2.0 * e, -hz));
}

float shadow(vec3 p, vec3 n) {
  if (uShadows == 0) return 1.0;
  float res = 1.0;
  float t = 0.08;
  vec3 o = p + n * 0.05;
  for (int i = 0; i < 20; i++) {
    float h = sceneDist(o + uSun * t);
    if (h < 0.002) return 0.0;
    res = min(res, 10.0 * h / t);
    t += clamp(h, 0.06, 0.6);
    if (t > 10.0) break;
  }
  return clamp(res, 0.0, 1.0);
}

void main() {
  vec2 uv = (gl_FragCoord.xy / uRes) * 2.0 - 1.0;
  uv.x *= uRes.x / uRes.y;
  vec3 rd = normalize(uCamFwd + uv.x * uTanHalfFov * uCamRight + uv.y * uTanHalfFov * uCamUp);
  vec3 ro = uCamPos;

  float t = 0.5;
  float obj = 0.0;
  float mat = 0.0;
  bool hit = false;
  for (int i = 0; i < 200; i++) {
    if (i >= uSteps) break;
    vec3 p = ro + rd * t;
    vec2 d = scene(p, obj);
    if (d.x < 0.0015 * t) { hit = true; mat = d.y; break; }
    t += d.x;
    if (t > MAX_DIST) break;
  }
  if (!hit) {
    outA = vec4(0.0, 1.0, 1.0, 0.0);
    outB = vec4(0.5, 1.0, 0.5, 0.0);
    return;
  }
  vec3 p = ro + rd * t;
  vec3 n;
  if (mat < 0.0) {
    // ground: its material comes from the tile data; below the sea surface it is water
    // wobble the tile lookup so borders between materials wander like drawn edges, not grid steps
    vec2 jit = vec2(vnoise(p.xz * 1.7), vnoise(p.xz * 1.7 + 9.3)) - 0.5;
    ivec2 c = clamp(ivec2(floor(p.xz + jit * 0.9)), ivec2(0), ivec2(int(uSize) - 1));
    float raw = texture(uHeight, p.xz / uSize).r;
    mat = raw < uSea ? 5.0 : floor(texelFetch(uTiles, c, 0).r * 255.0 + 0.5);
    n = mat == 5.0 ? vec3(0.0, 1.0, 0.0) : terrainNormal(p.xz);
    // steep slopes show bare rock (cliffs), whatever grows above them
    if (mat != 5.0 && mat != 4.0 && n.y < 0.7 && raw > uSea + 0.12) mat = 3.0;
    // ground marks: a filled warning disc with an inked rim, or a brief flash where a blow landed
    for (int i = 0; i < 8; i++) {
      if (i >= uMarkCount) break;
      float dm = length(p.xz - uMark[i].xy);
      float rr = uMark[i].z;
      if (dm < rr) mat = (dm > rr - 0.09 || uMark[i].w > 0.5) ? 31.0 : 30.0;
    }
  } else {
    n = sceneNormal(p, t);
  }
  float diff = max(dot(n, uSun), 0.0) * shadow(p, n);
  float light = clamp(0.18 + 0.82 * diff + 0.12 * n.y, 0.0, 1.0);
  float d = clamp(t / MAX_DIST, 0.0, 0.9999);
  float hi = floor(d * 255.0) / 255.0;
  outA = vec4(mat / 255.0, light, hi, fract(d * 255.0));
  outB = vec4(n * 0.5 + 0.5, obj);
}
`;

export const COMPOSITE_FS = /* glsl */ `#version 300 es
precision highp float;
precision highp int;

uniform sampler2D uA;
uniform sampler2D uB;
uniform vec2 uRes;         // canvas px
uniform vec2 uRenderRes;   // world-pass px
uniform float uBoil;       // integer, changes 6x a second
uniform vec2 uPaperOffset; // how far the world has slid on screen, px (anchors strokes to it)
uniform float uTime;
uniform float uDpr;
uniform vec3 uPaper;
uniform vec3 uInkScene;
uniform vec3 uInkHero;
uniform vec3 uShadeTint;
uniform vec3 uHighlight;
uniform float uHighlightOn;
uniform vec3 uMat[40];

out vec4 fragColor;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}

struct G { float mat; float light; float depth; vec3 n; float obj; };

G fetchG(vec2 px) {
  ivec2 c = clamp(ivec2(px * uRenderRes / uRes), ivec2(0), ivec2(uRenderRes) - 1);
  vec4 a = texelFetch(uA, c, 0);
  vec4 b = texelFetch(uB, c, 0);
  G g;
  g.mat = floor(a.r * 255.0 + 0.5);
  g.light = a.g;
  g.depth = a.b + a.a / 255.0;
  g.n = b.rgb * 2.0 - 1.0;
  g.obj = b.a;
  return g;
}

// One family of parallel strokes at angle 'ang', spacing 'sp' px. Returns ink coverage 0..1.
float strokes(vec2 p, float ang, float sp, float width, float seed) {
  vec2 dir = vec2(cos(ang), sin(ang));
  float u = dot(p, vec2(-dir.y, dir.x));
  float v = dot(p, dir);
  float k = floor(u / sp);
  float j = hash(vec2(k, seed + uBoil));
  float centre = (k + 0.5 + (j - 0.5) * 0.35) * sp;
  float w = width * (0.6 + 0.8 * hash(vec2(k, seed + 7.0)));
  float dist = abs(u - centre);
  float line = 1.0 - smoothstep(w * 0.5, w * 0.5 + 0.9 * uDpr, dist);
  // strokes break and fade along their length like a real pencil
  float along = noise(vec2(v * 0.035 / uDpr + k * 3.1, seed + uBoil * 0.37));
  line *= smoothstep(0.18, 0.42, along) * (0.65 + 0.35 * noise(vec2(v * 0.2 / uDpr, k)));
  return line;
}

float edge(vec2 px, float r) {
  G c = fetchG(px);
  float e = 0.0;
  // four neighbours, computed (some phone GPU drivers reject array constructors)
  for (int i = 0; i < 4; i++) {
    float s = (i < 2) ? 1.0 : -1.0;
    vec2 off = (i == 0 || i == 2) ? vec2(s * r, 0.0) : vec2(0.0, s * r);
    G o = fetchG(px + off);
    float dd = abs(o.depth - c.depth) / max(0.004, c.depth);
    e = max(e, smoothstep(0.06, 0.16, dd));
    e = max(e, smoothstep(0.75, 0.45, dot(o.n, c.n)) * step(0.01, c.obj));
    e = max(e, step(0.05, abs(o.obj - c.obj)));
    if (c.obj > 0.9 && o.mat != c.mat) e = max(e, 0.55);
    if (c.obj > 0.0 && c.obj < 0.4 && (o.mat >= 30.0) != (c.mat >= 30.0)) e = max(e, 0.75);
  }
  return e;
}

void main() {
  vec2 px = gl_FragCoord.xy;
  // hand wobble: contours and fills sample a slightly shifted spot, re-drawn with the boil
  vec2 wob = (vec2(noise(px * 0.03 + uBoil), noise(px * 0.03 - uBoil)) - 0.5) * 1.6 * uDpr;
  G g = fetchG(px + wob);

  // paper: cream with fibres and tooth
  float tooth = noise(px * 0.6 / uDpr) * 0.5 + noise(px * 0.13 / uDpr) * 0.5;
  vec3 col = uPaper * (0.955 + 0.06 * tooth);

  vec2 hp = px + uPaperOffset;
  float far = smoothstep(0.22, 0.6, g.depth);
  float lay = 1.0 - far;                // lay less with distance
  float sp = 4.2 * uDpr;

  if (g.obj > 0.0) {
    vec3 c = uMat[int(g.mat)];
    float L = g.light;
    if (g.mat == 5.0) {
      // water: loose horizontal strokes that drift
      float w = strokes(hp + vec2(0.0, sin(px.x * 0.02 / uDpr + uTime * 0.6) * 2.0 * uDpr), 0.0, 7.0 * uDpr, 1.4 * uDpr, 21.0);
      col *= mix(vec3(1.0), c, w * 0.75 * lay);
      col *= mix(vec3(1.0), c, 0.18 * lay);
    } else {
      float hero = step(0.9, g.obj);
      float ground = step(g.obj, 0.4);
      // ground leaves more bare paper than props and the hero
      float coverage = clamp(1.2 - L * (1.05 + 0.07 * ground), 0.0, 1.0) + hero * 0.3;
      float gsp = sp * (1.0 + 0.2 * ground);
      float a1 = strokes(hp, 0.52, gsp, 1.5 * uDpr, 1.0) * smoothstep(0.05, 0.35, coverage);
      a1 = max(a1, strokes(hp + vec2(gsp * 0.5), 0.52, gsp, 1.3 * uDpr, 2.0) * smoothstep(0.5, 0.85, coverage));
      col *= mix(vec3(1.0), c, a1 * (0.85 - 0.1 * ground) * lay);
      // a soft wash under the strokes so colour reads at a distance
      col *= mix(vec3(1.0), c, (0.2 + 0.16 * hero + 0.06 * ground) * lay * smoothstep(0.0, 0.4, coverage));
      // shade: a second, deeper pencil crossing the first
      vec3 shade = mix(c * 0.55, uShadeTint, 0.45);
      float a2 = strokes(hp, -0.7, sp * 1.1, 1.5 * uDpr, 3.0) * smoothstep(0.55, 0.3, L);
      col *= mix(vec3(1.0), shade, a2 * 0.85 * lay);
      float a3 = strokes(hp, 1.45, sp * 1.2, 1.4 * uDpr, 4.0) * smoothstep(0.32, 0.12, L);
      col *= mix(vec3(1.0), shade * 0.8, a3 * 0.8 * lay);
      // light on toned paper: a white pencil
      if (uHighlightOn > 0.5) {
        float hl = strokes(hp, 0.52, sp * 1.3, 1.3 * uDpr, 5.0) * smoothstep(0.78, 0.95, L);
        col = mix(col, uHighlight, hl * 0.7 * lay);
      }
    }
    // ink: sepia pen for scenery, a bold dark contour for the hero
    float isHero = step(0.9, g.obj);
    float e = edge(px + wob, (isHero > 0.5 ? 1.6 : 1.0) * uDpr);
    float eh = edge(px + wob, 2.2 * uDpr) * isHero;
    vec3 ink = isHero > 0.5 ? uInkHero : uInkScene;
    col = mix(col, ink, max(e * (0.85 - 0.6 * far), eh * 0.9));
  } else {
    // sky: bare paper, with the silhouette of the land drawn where it meets it
    float e = edge(px + wob, 1.0 * uDpr);
    col = mix(col, uInkScene, e * 0.5);
  }
  fragColor = vec4(col, 1.0);
}
`;
