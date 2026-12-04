import { describe, expect, it } from 'vitest'
import fixture from '../../fixtures/demo_m1.json'
import { ratioFrame, timeline } from '../../renderer/clock'
import { animate, ease, sample } from '../../renderer/motion'
import type { Demo, Motion } from '../../renderer/types'

const demo = fixture as Demo

describe('integer frame clock', () => {
  const clock = timeline(demo.scenes)
  it('locates cuts and the last frame exactly', () => {
    expect(clock.total).toBe(900)
    expect(clock.locate(179).frame).toBe(179)
    expect(clock.locate(180)).toEqual({ scene: demo.scenes[1], frame: 0 })
    expect(clock.locate(899).frame).toBe(179)
    for (const frame of [-1, .5, 900, NaN]) expect(() => clock.locate(frame)).toThrow(RangeError)
    expect(ratioFrame(1, 180)).toBe(179)
  })
})

describe('keyframe motion', () => {
  it('samples all clips with finite angles and bounded easing', () => {
    const clips: Motion[] = ['idle', 'walk', 'wave', 'point', 'talk', 'think', 'lie',
      'sit', 'surprise', 'look_up', 'blink']
    for (const clip of clips) {
      for (const frame of [0, 1, 12, 120]) {
        expect(Object.values(sample(clip, frame, 30)).every(Number.isFinite)).toBe(true)
      }
    }
    expect([ease(-1), ease(.5), ease(2)]).toEqual([0, .5, 1])
    expect(sample('walk', 0, 20)).toEqual(sample('walk', 17, 20))
  })

  it('blends at the walk → wave boundary and holds the destination', () => {
    const scene = demo.scenes[4]
    const actor = scene.characters[0]
    const cut = ratioFrame(scene.events[0].at_ratio, scene.duration_frames)
    expect(animate(actor, scene, cut, 30).pose).toEqual(sample('walk', cut, 30))
    expect(animate(actor, scene, cut + 8, 30).pose).toEqual(sample('wave', 8, 30))
    expect(animate(actor, scene, cut + 8, 30).offset).toBe(actor.travel)
  })
})
