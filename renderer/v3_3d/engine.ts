import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { Scene, V2StageRuntime } from '../types'
import { easeOutBack, interpolate, physicsSpring } from '../v2/easing'

export function isThreeTemplate(template?: string | null, customCodeMode?: string | null): boolean {
  if (!template) return false
  if (template.startsWith('three_')) return true
  return template === 'custom_code_scene' && customCodeMode === 'three'
}

const FORBIDDEN_THREE_PATTERNS: RegExp[] = [
  /\bfetch\s*\(/i,
  /\bXMLHttpRequest\b/i,
  /\bWebSocket\b/i,
  /\bwindow\s*\.\s*location/i,
  /\bdocument\s*\.\s*cookie/i,
  /\blocalStorage\b/i,
  /\bsessionStorage\b/i,
  /\bindexedDB\b/i,
  /\beval\s*\(/i,
  /\bnew\s+Function\b/i,
  /\bimport\s*\(/i,
  /<\s*script\b/i,
  /\bonerror\s*=/i,
  /\bonload\s*=/i,
  /javascript\s*:/i,
  /\brequire\s*\(/i,
  /\bprocess\s*\./i,
]

export class ThreeSceneController {
  private renderer: THREE.WebGLRenderer
  private scene: THREE.Scene
  private camera: THREE.PerspectiveCamera
  private root: THREE.Group
  private activeKey = ''
  private glbCache = new Map<string, THREE.Object3D>()
  private gltfLoader = new GLTFLoader()
  private disposables: { dispose: () => void }[] = []

  constructor(canvas: HTMLCanvasElement, width: number, height: number) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      preserveDrawingBuffer: true,
    })
    this.renderer.setSize(width, height, false)
    this.renderer.setPixelRatio(1)
    this.renderer.shadowMap.enabled = true
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.15

    this.scene = new THREE.Scene()
    this.camera = new THREE.PerspectiveCamera(42, width / Math.max(1, height), 0.1, 100)
    this.camera.position.set(0, 2.2, 8.2)
    this.camera.lookAt(0, 0.3, 0)

    this.root = new THREE.Group()
    this.scene.add(this.root)
    this.setupLights()
  }

  private setupLights(): void {
    const amb = new THREE.AmbientLight(0xdbeafe, 0.7)
    const key = new THREE.DirectionalLight(0xffffff, 2.1)
    key.position.set(5, 8, 6)
    key.castShadow = true
    const rim = new THREE.DirectionalLight(0x38bdf8, 1.4)
    rim.position.set(-6, 3, -5)
    const fill = new THREE.PointLight(0xf5c518, 1.2, 22)
    fill.position.set(3, -1, 5)
    this.scene.add(amb, key, rim, fill)
  }

  private clearRoot(): void {
    this.root.traverse(obj => {
      const anyObj = obj as unknown as {
        geometry?: { dispose?: () => void }
        material?: { dispose?: () => void } | Array<{ dispose?: () => void }>
      }
      if (anyObj.geometry?.dispose) anyObj.geometry.dispose()
      if (Array.isArray(anyObj.material)) {
        for (const m of anyObj.material) m?.dispose?.()
      } else if (anyObj.material?.dispose) {
        anyObj.material.dispose()
      }
    })
    while (this.root.children.length > 0) {
      this.root.remove(this.root.children[0])
    }
    for (const d of this.disposables) d.dispose()
    this.disposables = []
  }

  private renderCustomThreeScene(
    sceneData: Scene,
    frame: number,
    fps: number,
    runtime: V2StageRuntime,
  ): void {
    this.clearRoot()
    const accentHex = runtime.palette.accent || '#F5C518'
    const grid = new THREE.GridHelper(20, 20, accentHex, '#1E293B')
    grid.position.y = -1.6
    this.root.add(grid)

    const code = (sceneData.custom_code ?? '').trim()
    const blocked = FORBIDDEN_THREE_PATTERNS.some(pat => pat.test(code))
    if (!code || blocked) {
      const fallback = new THREE.Mesh(
        this.track(new THREE.IcosahedronGeometry(1.1, 0)),
        this.track(new THREE.MeshStandardMaterial({ color: blocked ? '#EF4444' : accentHex, wireframe: true })),
      )
      fallback.rotation.y = (frame / Math.max(1, fps)) * 0.8
      this.root.add(fallback)
      return
    }

    const dur = Math.max(1, sceneData.duration_frames - 1)
    const progress = frame / dur
    const t = frame / Math.max(1, fps)
    const width = runtime.aspect === '9:16' ? 1080 : 1920
    const height = runtime.aspect === '9:16' ? 1920 : 1080
    const ctx = {
      THREE,
      root: this.root,
      camera: this.camera,
      frame,
      fps,
      t,
      progress,
      width,
      height,
      palette: runtime.palette,
      sceneData,
      spring: (f: number, fpsArg = fps, delay = 0, stiffness = 170, damping = 14) =>
        physicsSpring(f, fpsArg, { delay, stiffness, damping }),
      interpolate,
      easeOutBack,
      track: <T extends { dispose: () => void }>(o: T) => this.track(o),
    }

    const trimmed = code.replace(/^export\s+default\s+/, '')
    const body = /^(?:async\s+)?(?:function\b|\(?\s*ctx\s*\)?\s*=>)/.test(trimmed)
      ? `const __fn = (${trimmed}); __fn(ctx);`
      : trimmed
    try {
      const fn = new Function(
        'ctx',
        `const { THREE, root, camera, frame, fps, t, progress, width, height, palette, sceneData, spring, interpolate, easeOutBack, track } = ctx;\n${body}`,
      )
      fn(ctx)
    } catch {
      const errMesh = new THREE.Mesh(
        this.track(new THREE.BoxGeometry(1.4, 1.4, 1.4)),
        this.track(new THREE.MeshStandardMaterial({ color: '#F59E0B', wireframe: true })),
      )
      errMesh.rotation.y = t * 0.9
      this.root.add(errMesh)
    }
  }

  private track<T extends { dispose: () => void }>(obj: T): T {
    this.disposables.push(obj)
    return obj
  }

  private async ensureGlbLoaded(url: string): Promise<THREE.Object3D | null> {
    if (this.glbCache.has(url)) {
      return this.glbCache.get(url)!.clone()
    }
    try {
      const gltf = await this.gltfLoader.loadAsync(url)
      const model = gltf.scene
      const box = new THREE.Box3().setFromObject(model)
      const size = new THREE.Vector3()
      const center = new THREE.Vector3()
      box.getSize(size)
      box.getCenter(center)
      const maxDim = Math.max(0.01, size.x, size.y, size.z)
      const scale = 2.8 / maxDim
      model.scale.setScalar(scale)
      model.position.set(-center.x * scale, -box.min.y * scale - 0.6, -center.z * scale)
      this.glbCache.set(url, model)
      return model.clone()
    } catch {
      return null
    }
  }

  private async buildSceneContent(sceneData: Scene, runtime: V2StageRuntime): Promise<void> {
    this.clearRoot()
    const accentHex = runtime.palette.accent || '#F5C518'
    const accent = new THREE.Color(accentHex)
    const tpl = sceneData.template || 'three_kinetic_stage'

    // Subtle glowing floor grid common to most 3D scenes
    const grid = new THREE.GridHelper(20, 20, accentHex, '#1E293B')
    grid.position.y = -1.6
    this.root.add(grid)

    if (tpl === 'three_bar_chart') {
      const bars = sceneData.chart_data?.bars ?? [
        { label: 'A', value: 35, highlight: false },
        { label: 'B', value: 62, highlight: false },
        { label: 'C', value: 94, highlight: true },
        { label: 'D', value: 48, highlight: false },
      ]
      const maxV = Math.max(1, ...bars.map(b => b.value))
      const count = bars.length
      const group = new THREE.Group()
      group.name = 'bars'
      bars.slice(0, 6).forEach((b, idx) => {
        const normH = Math.max(0.35, (b.value / maxV) * 3.2)
        const geo = this.track(new THREE.BoxGeometry(0.85, normH, 0.85))
        const mat = this.track(new THREE.MeshStandardMaterial({
          color: b.highlight ? accent : new THREE.Color('#38BDF8'),
          emissive: b.highlight ? accent : new THREE.Color('#0284C7'),
          emissiveIntensity: b.highlight ? 0.35 : 0.14,
          roughness: 0.28,
          metalness: 0.55,
        }))
        const mesh = new THREE.Mesh(geo, mat)
        mesh.position.set((idx - (count - 1) / 2) * 1.45, -1.6 + normH / 2, 0)
        mesh.userData = { targetH: normH, idx }
        group.add(mesh)
      })
      this.root.add(group)
      return
    }

    if (tpl === 'three_floating_cards') {
      const td = (sceneData.template_data ?? {}) as Record<string, unknown>
      const count = Math.min(4, Math.max(3, Array.isArray(td.bullets) ? td.bullets.length : 3))
      const group = new THREE.Group()
      group.name = 'cards'
      for (let i = 0; i < count; i++) {
        const card = new THREE.Mesh(
          this.track(new THREE.BoxGeometry(1.85, 2.3, 0.12)),
          this.track(new THREE.MeshStandardMaterial({
            color: i === 0 ? accent : new THREE.Color('#1E293B'),
            emissive: i === 0 ? accent : new THREE.Color('#0EA5E9'),
            emissiveIntensity: i === 0 ? 0.28 : 0.15,
            roughness: 0.2,
            metalness: 0.65,
          })),
        )
        const angle = (i - (count - 1) / 2) * 0.48
        card.position.set(Math.sin(angle) * 3.1, 0.15, Math.cos(angle) * 1.1 - 0.8)
        card.rotation.y = -angle * 0.65
        card.userData = { baseY: 0.15, idx: i }
        group.add(card)
      }
      this.root.add(group)
      return
    }

    if (tpl === 'three_brain_network') {
      const group = new THREE.Group()
      group.name = 'brain'
      const pts: THREE.Vector3[] = []
      const nodeCount = 28
      for (let i = 0; i < nodeCount; i++) {
        const phi = Math.acos(1 - (2 * (i + 0.5)) / nodeCount)
        const theta = Math.PI * (1 + Math.sqrt(5)) * i
        const r = 1.65 + (i % 3) * 0.35
        const v = new THREE.Vector3(
          r * Math.sin(phi) * Math.cos(theta),
          r * Math.cos(phi) * 0.85,
          r * Math.sin(phi) * Math.sin(theta),
        )
        pts.push(v)
        const sphere = new THREE.Mesh(
          this.track(new THREE.IcosahedronGeometry(i % 4 === 0 ? 0.17 : 0.11, 1)),
          this.track(new THREE.MeshStandardMaterial({
            color: i % 4 === 0 ? accent : new THREE.Color('#38BDF8'),
            emissive: i % 4 === 0 ? accent : new THREE.Color('#38BDF8'),
            emissiveIntensity: 0.75,
            roughness: 0.2,
          })),
        )
        sphere.position.copy(v)
        group.add(sphere)
      }
      const linePts: number[] = []
      for (let i = 0; i < pts.length; i++) {
        for (let j = i + 1; j < pts.length; j++) {
          if (pts[i].distanceTo(pts[j]) < 1.65) {
            linePts.push(pts[i].x, pts[i].y, pts[i].z, pts[j].x, pts[j].y, pts[j].z)
          }
        }
      }
      const lineGeo = this.track(new THREE.BufferGeometry())
      lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(linePts, 3))
      const lines = new THREE.LineSegments(
        lineGeo,
        this.track(new THREE.LineBasicMaterial({ color: '#7DD3FC', transparent: true, opacity: 0.55 })),
      )
      group.add(lines)
      group.position.y = 0.35
      this.root.add(group)
      return
    }

    if (tpl === 'three_data_globe') {
      const group = new THREE.Group()
      group.name = 'globe'
      const core = new THREE.Mesh(
        this.track(new THREE.SphereGeometry(2.05, 32, 24)),
        this.track(new THREE.MeshStandardMaterial({
          color: '#0F172A',
          roughness: 0.45,
          metalness: 0.7,
        })),
      )
      const wire = new THREE.Mesh(
        this.track(new THREE.SphereGeometry(2.08, 22, 16)),
        this.track(new THREE.MeshBasicMaterial({ color: '#38BDF8', wireframe: true, transparent: true, opacity: 0.28 })),
      )
      group.add(core, wire)
      for (let i = 0; i < 32; i++) {
        const phi = Math.acos(1 - (2 * (i + 0.5)) / 32)
        const theta = Math.PI * (1 + Math.sqrt(5)) * i
        const dot = new THREE.Mesh(
          this.track(new THREE.SphereGeometry(0.065, 8, 8)),
          this.track(new THREE.MeshBasicMaterial({ color: i % 3 === 0 ? accentHex : '#38BDF8' })),
        )
        dot.position.set(
          2.14 * Math.sin(phi) * Math.cos(theta),
          2.14 * Math.cos(phi),
          2.14 * Math.sin(phi) * Math.sin(theta),
        )
        group.add(dot)
      }
      group.position.y = 0.3
      this.root.add(group)
      return
    }

    if (tpl === 'three_glb_showcase') {
      const group = new THREE.Group()
      group.name = 'glb'
      const pedestal = new THREE.Mesh(
        this.track(new THREE.CylinderGeometry(2.0, 2.25, 0.35, 36)),
        this.track(new THREE.MeshStandardMaterial({ color: '#1E293B', metalness: 0.8, roughness: 0.25 })),
      )
      pedestal.position.y = -1.25
      const ring = new THREE.Mesh(
        this.track(new THREE.TorusGeometry(2.05, 0.04, 12, 48)),
        this.track(new THREE.MeshBasicMaterial({ color: accentHex })),
      )
      ring.rotation.x = Math.PI / 2
      ring.position.y = -1.06
      group.add(pedestal, ring)

      const url = sceneData.model_asset_id ? runtime.assetUrls[sceneData.model_asset_id] : undefined
      const loaded = url ? await this.ensureGlbLoaded(url) : null
      if (loaded) {
        loaded.name = 'model_obj'
        group.add(loaded)
      } else {
        const knot = new THREE.Mesh(
          this.track(new THREE.TorusKnotGeometry(1.0, 0.32, 96, 20)),
          this.track(new THREE.MeshStandardMaterial({
            color: accent,
            emissive: accent,
            emissiveIntensity: 0.22,
            metalness: 0.85,
            roughness: 0.18,
          })),
        )
        knot.position.y = 0.35
        knot.name = 'model_obj'
        group.add(knot)
      }
      this.root.add(group)
      return
    }

    // Default: three_kinetic_stage
    const stageGroup = new THREE.Group()
    stageGroup.name = 'kinetic'
    const crystal = new THREE.Mesh(
      this.track(new THREE.OctahedronGeometry(1.35, 0)),
      this.track(new THREE.MeshStandardMaterial({
        color: accent,
        emissive: accent,
        emissiveIntensity: 0.32,
        metalness: 0.75,
        roughness: 0.15,
      })),
    )
    crystal.position.y = 0.4
    crystal.name = 'centerpiece'
    const orbit = new THREE.Mesh(
      this.track(new THREE.TorusGeometry(2.3, 0.045, 16, 64)),
      this.track(new THREE.MeshBasicMaterial({ color: '#38BDF8' })),
    )
    orbit.rotation.x = 1.15
    orbit.position.y = 0.4
    orbit.name = 'orbit'
    stageGroup.add(crystal, orbit)
    this.root.add(stageGroup)
  }

  async renderFrame(sceneData: Scene, frame: number, fps: number, runtime: V2StageRuntime): Promise<void> {
    const isCustomThree = sceneData.template === 'custom_code_scene' && sceneData.custom_code_mode === 'three'
    const t = frame / Math.max(1, fps)
    const dur = Math.max(1, sceneData.duration_frames - 1)
    const progress = frame / dur
    const isVert = runtime.aspect === '9:16'

    // Update Three background clear color (transparent if compositing over video)
    if (runtime.transparent && sceneData.video_asset_id) {
      this.renderer.setClearColor(0x000000, 0)
    } else {
      this.renderer.setClearColor(0x070b16, 1)
    }

    // Smooth cinematic camera orbit & push-in
    const camZ = interpolate(progress, [0, 1], [isVert ? 10.6 : 8.4, isVert ? 9.2 : 6.9])
    const camAngle = Math.sin(t * 0.45) * 0.24
    this.camera.position.set(Math.sin(camAngle) * camZ, 2.1 + Math.sin(t * 0.35) * 0.25, Math.cos(camAngle) * camZ)
    this.camera.lookAt(0, 0.2, 0)

    if (isCustomThree) {
      this.activeKey = ''
      this.renderCustomThreeScene(sceneData, frame, fps, runtime)
      this.renderer.render(this.scene, this.camera)
      return
    }

    const key = JSON.stringify({
      id: sceneData.scene_id,
      tpl: sceneData.template,
      model: sceneData.model_asset_id,
      bars: sceneData.chart_data?.bars,
      accent: runtime.palette.accent,
    })
    if (key !== this.activeKey) {
      this.activeKey = key
      await this.buildSceneContent(sceneData, runtime)
    }

    // Deterministic per-template object motion
    const barsGroup = this.root.getObjectByName('bars')
    if (barsGroup) {
      barsGroup.children.forEach(mesh => {
        const idx = Number(mesh.userData.idx || 0)
        const targetH = Number(mesh.userData.targetH || 1)
        const s = physicsSpring(frame, fps, { delay: idx * 5, stiffness: 160, damping: 14 })
        mesh.scale.y = Math.max(0.02, s)
        mesh.position.y = -1.6 + (targetH * mesh.scale.y) / 2
      })
    }
    const cardsGroup = this.root.getObjectByName('cards')
    if (cardsGroup) {
      cardsGroup.children.forEach(card => {
        const idx = Number(card.userData.idx || 0)
        const s = physicsSpring(frame, fps, { delay: idx * 6, stiffness: 150, damping: 14 })
        card.scale.setScalar(Math.max(0.01, s))
        card.position.y = 0.15 + Math.sin(t * 1.8 + idx) * 0.18
      })
    }
    const brainGroup = this.root.getObjectByName('brain')
    if (brainGroup) {
      brainGroup.rotation.y = t * 0.48
      brainGroup.rotation.x = Math.sin(t * 0.3) * 0.15
    }
    const globeGroup = this.root.getObjectByName('globe')
    if (globeGroup) {
      globeGroup.rotation.y = t * 0.42
      globeGroup.rotation.z = 0.2
    }
    const glbObj = this.root.getObjectByName('model_obj')
    if (glbObj) {
      glbObj.rotation.y = t * 0.7
    }
    const center = this.root.getObjectByName('centerpiece')
    const orbit = this.root.getObjectByName('orbit')
    if (center && orbit) {
      const s = physicsSpring(frame, fps, { stiffness: 180, damping: 13 })
      center.scale.setScalar(Math.max(0.01, s))
      center.rotation.y = t * 0.9
      orbit.rotation.z = t * 1.1
    }

    this.renderer.render(this.scene, this.camera)
  }

  dispose(): void {
    this.clearRoot()
    this.renderer.dispose()
  }
}
