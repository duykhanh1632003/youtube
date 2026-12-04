import { animate } from './motion'
import type { Character, Scene } from './types'

export function drawRig(ctx: CanvasRenderingContext2D, character: Character, scene: Scene, frame: number, fps: number) {
  const { pose, blink, mouthOpen, offset } = animate(character, scene, frame, fps)
  const branch = (x: number, y: number, angle: number, draw: () => void) => {
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(angle)
    draw()
    ctx.restore()
  }
  const line = (x: number, y: number) => {
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.lineTo(x, y)
    ctx.stroke()
  }
  const oval = (x: number, y: number, rx: number, ry: number, fill = false) => {
    ctx.beginPath()
    ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2)
    if (fill) ctx.fill()
    else ctx.stroke()
  }
  branch((character.x + offset) * 1920, character.y * 1080, pose.root ?? 0, () => {
    ctx.scale(character.scale, character.scale)
    ctx.lineWidth = 12
    ctx.strokeStyle = ctx.fillStyle = '#111111'
    ctx.lineCap = 'round'
    for (const side of ['left', 'right'] as const) {
      branch(side === 'left' ? -12 : 12, 0, pose[`${side}Hip`] ?? 0, () => {
        line(0, 91)
        branch(0, 91, pose[`${side}Knee`] ?? 0, () => {
          line(0, 82)
          branch(0, 82, 0, () => line(19, 0))
        })
      })
    }
    branch(0, 0, pose.torso ?? 0, () => {
      line(0, -133)
      for (const side of ['left', 'right'] as const) {
        branch(side === 'left' ? -5 : 5, -111,
          (side === 'left' ? .24 : -.24) + (pose[`${side}Shoulder`] ?? 0), () => {
            line(0, 68)
            branch(0, 68, pose[`${side}Elbow`] ?? 0, () => {
              line(0, 61)
              oval(0, 61, 7, 7, true)
            })
          })
      }
      if (character.accessory === 'tie') {
        ctx.fillStyle = '#F5C518'
        ctx.fillRect(-9, -105, 18, 57)
        ctx.fillStyle = '#111111'
      }
      branch(0, -133, pose.neck ?? 0, () => {
        line(0, -18)
        ctx.fillStyle = '#FFFFFF'
        oval(0, -65, 55, 53, true)
        oval(0, -65, 55, 53)
        ctx.fillStyle = '#111111'
        ctx.lineWidth = 5
        for (const x of [-16, 20]) {
          oval(x, -69, 5, blink ? 1 : 7, true)
          ctx.beginPath()
          ctx.moveTo(x - 8, -84)
          ctx.lineTo(x + 8, -87)
          ctx.stroke()
          if (character.accessory === 'glasses') oval(x, -69, 13, 12)
        }
        oval(5, -46, mouthOpen ? 9 : 7, mouthOpen ? 10 : 2, true)
        if (character.accessory === 'hair') oval(0, -116, 27, 8, true)
      })
    })
  })
}
