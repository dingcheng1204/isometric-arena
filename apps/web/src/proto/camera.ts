// Orbit camera, screen projection and camera-relative movement for the P0 prototype. Pure maths.
// World axes: x and y on the ground (tiles), height up. GL vectors are (x, height, y).

import type { Camera } from './renderer';

type V3 = [number, number, number];

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** A camera `dist` away from `target`, raised by `pitch`, turned around it by `yaw`. */
export function orbitCamera(target: V3, yaw: number, pitch: number, dist: number, fovDeg: number): Camera {
  const horiz = Math.cos(pitch) * dist;
  const pos: V3 = [
    target[0] + Math.sin(yaw) * horiz,
    target[1] + Math.sin(pitch) * dist,
    target[2] + Math.cos(yaw) * horiz,
  ];
  const fwd = norm(sub(target, pos));
  const right = norm(cross(fwd, [0, 1, 0]));
  const up = cross(right, fwd);
  return { pos, right, up, fwd, tanHalfFov: Math.tan((fovDeg * Math.PI) / 360) };
}

/** Screen position in px (y down) of a GL-space point, or null when it is behind the camera. */
export function project(p: V3, c: Camera, w: number, h: number): [number, number] | null {
  const d = sub(p, c.pos);
  const z = dot(d, c.fwd);
  if (z <= 1e-6) return null;
  const x = dot(d, c.right) / (z * c.tanHalfFov);
  const y = dot(d, c.up) / (z * c.tanHalfFov);
  // The shader stretches x by the aspect ratio, so undo it here.
  return [w / 2 + (x * h) / 2, h / 2 - (y * h) / 2];
}

/**
 * Ground direction for held keys, relative to where the camera looks: W walks away from the camera,
 * D to its right. Returns a unit vector in world (x, y), or zero.
 */
export function moveDirection(
  keys: { up: boolean; down: boolean; left: boolean; right: boolean },
  yaw: number,
): { x: number; y: number } {
  const f = (keys.up ? 1 : 0) - (keys.down ? 1 : 0);
  const r = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
  if (f === 0 && r === 0) return { x: 0, y: 0 };
  // forward on the ground = from the camera towards the target
  const fx = -Math.sin(yaw);
  const fy = -Math.cos(yaw);
  const rx = Math.cos(yaw);
  const ry = -Math.sin(yaw);
  const x = fx * f + rx * r;
  const y = fy * f + ry * r;
  const l = Math.hypot(x, y);
  return { x: x / l, y: y / l };
}
