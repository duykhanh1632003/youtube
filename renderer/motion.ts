import type { Character, Motion, Scene } from './types'
import { ratioFrame } from './clock'

export const joints = ['root', 'torso', 'neck', 'leftShoulder', 'leftElbow', 'rightShoulder',
  'rightElbow', 'leftHip', 'leftKnee', 'rightHip', 'rightKnee'] as const
type Joint = typeof joints[number]
type Pose = Partial<Record<Joint, number>>
type Keyframe = readonly [number, Pose]
type Clip = { seconds: number; loop?: boolean; keys: readonly Keyframe[] }

const clips: Record<Motion, Clip> = {
  idle: { seconds: 2.4, loop: true, keys: [[0, {}], [.5, { torso: .045, neck: -.03 }], [1, {}]] },
  walk: { seconds: .85, loop: true, keys: [
    [0, { leftHip: .46, rightHip: -.46, leftShoulder: -.35, rightShoulder: .35 }],
    [.25, { rightKnee: -.62, leftShoulder: -.1, rightShoulder: .1 }],
    [.5, { leftHip: -.46, rightHip: .46, leftShoulder: .35, rightShoulder: -.35 }],
    [.75, { leftKnee: -.62, leftShoulder: .1, rightShoulder: -.1 }],
    [1, { leftHip: .46, rightHip: -.46, leftShoulder: -.35, rightShoulder: .35 }],
  ] },
  wave: { seconds: .9, loop: true, keys: [[0, { rightShoulder: -2.1, rightElbow: -.75 }],
    [.5, { rightShoulder: -2.1, rightElbow: -.1 }], [1, { rightShoulder: -2.1, rightElbow: -.75 }]] },
  point: { seconds: 1.4, loop: true, keys: [[0, { rightShoulder: -1.48 }],
    [.5, { rightShoulder: -1.75, neck: .08 }], [1, { rightShoulder: -1.48 }]] },
  talk: { seconds: .65, loop: true, keys: [[0, { rightShoulder: -.45 }],
    [.5, { rightShoulder: -.9, rightElbow: -.65, neck: -.08 }], [1, { rightShoulder: -.45 }]] },
  think: { seconds: 2, keys: [[0, { rightShoulder: -.55 }],
    [1, { rightShoulder: -.9, rightElbow: -1.75, neck: .16 }]] },
  lie: { seconds: 2.5, loop: true, keys: [[0, { root: -1.57 }],
    [.5, { root: -1.57, torso: .04 }], [1, { root: -1.57 }]] },
  sit: { seconds: .45, keys: [[0, {}], [1, { leftHip: -1.45, rightHip: -1.65, leftKnee: 1.45, rightKnee: 1.65 }]] },
  surprise: { seconds: .38, keys: [[0, {}], [1, { leftShoulder: 2.15, rightShoulder: -2.15, neck: -.15 }]] },
  look_up: { seconds: .42, keys: [[0, {}], [1, { neck: -.32, torso: -.06 }]] },
  blink: { seconds: .16, keys: [[0, {}], [1, {}]] },
}

export function ease(value: number) {
  const bounded = Math.min(1, Math.max(0, value))
  return bounded * bounded * (3 - 2 * bounded)
}

function mix(from: Pose, to: Pose, amount: number): Pose {
  return Object.fromEntries(joints.map(joint => {
    const start = from[joint] ?? 0
    const end = to[joint] ?? 0
    return [joint, amount === 1 ? end : start + (end - start) * amount]
  }))
}

export function sample(motion: Motion, frame: number, fps: number): Pose {
  const clip = clips[motion]
  const elapsed = Math.max(0, frame) / (fps * clip.seconds)
  const phase = clip.loop ? elapsed % 1 : Math.min(1, elapsed)
  const next = clip.keys.findIndex(([time], index) => index > 0 && time >= phase)
  const [start, from] = clip.keys[next - 1]
  const [end, to] = clip.keys[next]
  return mix(from, to, ease((phase - start) / (end - start)))
}

export function animate(character: Character, scene: Scene, frame: number, fps: number) {
  const changes = scene.events
    .filter(event => event.target === character.id)
    .map(event => ({ ...event, frame: ratioFrame(event.at_ratio, scene.duration_frames) }))
    .sort((a, b) => a.frame - b.frame)
  let motion = character.motion
  let start = 0
  let pose = sample(motion, frame, fps)
  let blink = frame % Math.round(3.4 * fps) >= Math.round(3.4 * fps) - 3
  for (const change of changes) {
    if (change.frame > frame) break
    const elapsed = frame - change.frame
    if (change.action === 'blink') {
      blink ||= elapsed < Math.ceil(fps * clips.blink.seconds)
      continue
    }
    pose = mix(pose, sample(change.action, elapsed, fps), ease(elapsed / 8))
    motion = change.action
    start = change.frame
  }
  const travelEnd = changes.find(change => change.action !== 'blink')?.frame ?? scene.duration_frames - 1
  return {
    pose,
    blink: blink || (motion === 'blink' && frame < Math.ceil(fps * clips.blink.seconds)),
    mouthOpen: motion === 'surprise' || (motion === 'talk' && Math.sin((frame - start) * 19 / fps) > 0),
    offset: character.travel * Math.min(1, frame / Math.max(1, travelEnd)),
  }
}
