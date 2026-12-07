export function clamp(val: number, min = 0, max = 1): number {
  return Math.min(max, Math.max(min, val))
}

export function easeOutCubic(t: number): number {
  const x = clamp(t)
  return 1 - (1 - x) ** 3
}

export function easeOutBack(t: number): number {
  const x = clamp(t)
  const c1 = 1.70158
  const c3 = c1 + 1
  return 1 + c3 * (x - 1) ** 3 + c1 * (x - 1) ** 2
}

export function spring(frame: number, fps: number, delayFrames = 0, stiffness = 180, damping = 16): number {
  const t = Math.max(0, frame - delayFrames) / Math.max(1, fps)
  if (t <= 0) return 0
  const omega = Math.sqrt(stiffness)
  const zeta = damping / (2 * omega)
  if (zeta >= 1) {
    return clamp(1 - Math.exp(-omega * t) * (1 + omega * t), 0, 1)
  }
  const omegaD = omega * Math.sqrt(1 - zeta * zeta)
  const val = 1 - Math.exp(-zeta * omega * t) * (Math.cos(omegaD * t) + (zeta / Math.sqrt(1 - zeta * zeta)) * Math.sin(omegaD * t))
  return Math.max(0, val)
}

export function physicsSpring(
  frame: number,
  fps: number,
  opts: { delay?: number; mass?: number; stiffness?: number; damping?: number } = {},
): number {
  const delay = opts.delay ?? 0
  const mass = Math.max(0.2, opts.mass ?? 1)
  const stiffness = Math.max(10, opts.stiffness ?? 170)
  const damping = Math.max(2, opts.damping ?? 15)
  const t = Math.max(0, frame - delay) / Math.max(1, fps)
  if (t <= 0) return 0
  const omega0 = Math.sqrt(stiffness / mass)
  const zeta = damping / (2 * Math.sqrt(stiffness * mass))
  if (zeta >= 1) {
    return clamp(1 - Math.exp(-omega0 * t) * (1 + omega0 * t), 0, 1)
  }
  const omegaD = omega0 * Math.sqrt(1 - zeta * zeta)
  return Math.max(0, 1 - Math.exp(-zeta * omega0 * t) * (Math.cos(omegaD * t) + (zeta / Math.sqrt(1 - zeta * zeta)) * Math.sin(omegaD * t)))
}

export function interpolate(
  value: number,
  inRange: [number, number],
  outRange: [number, number],
  shouldClamp = true,
): number {
  const [inMin, inMax] = inRange
  const [outMin, outMax] = outRange
  if (inMax === inMin) return outMin
  let t = (value - inMin) / (inMax - inMin)
  if (shouldClamp) t = clamp(t, 0, 1)
  return outMin + t * (outMax - outMin)
}

export function progressInRange(frame: number, startFrame: number, spanFrames: number): number {
  if (spanFrames <= 0) return frame >= startFrame ? 1 : 0
  return clamp((frame - startFrame) / spanFrames)
}

export function escapeHtml(str: string): string {
  return str
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}
