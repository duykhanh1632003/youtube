export type Motion = 'idle' | 'walk' | 'wave' | 'point' | 'talk' | 'think' | 'lie' | 'sit' | 'surprise' | 'look_up' | 'blink'
export type Background = 'bedroom_night' | 'office' | 'whiteboard' | 'meeting' | 'train' | 'izakaya'
export type Prop = 'bed' | 'alarm_clock' | 'thought_bubble' | 'laptop' | 'phone' | 'documents' | 'coffee' | 'brain' | 'bulb' | 'question' | 'arrow' | 'chart' | 'experiment'
export interface Placement {
  id: string
  x: number
  y: number
  scale: number
}
export interface Character extends Placement {
  rig_id: 'stickman_v1'
  motion: Motion
  accessory: 'none' | 'tie' | 'glasses' | 'hair'
  travel: number
}
export interface Scene {
  scene_id: string
  duration_frames: number
  narration_ja: string
  background_id: Background
  characters: Character[]
  props: (Placement & { asset_id: Prop; reveal: number })[]
  events: { target: string; action: Motion; at_ratio: number }[]
  camera: { preset: 'static' | 'slow_zoom' | 'pan'; strength: number }
  text: { label: string; x: number; y: number; reveal: number }[]
}
export interface Demo {
  schema_version: 1
  fps: number
  scenes: Scene[]
}
