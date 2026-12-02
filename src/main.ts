import { isSpecies, spawnAgent } from './agents/fauna'
import { AmbientBgm } from './audio/bgm'
import { Clock } from './core/loop'
import type { EcoMode, LidState, LightMode } from './core/world'
import { Simulation } from './core/simulation'
import { Mat } from './materials/registry'
import { Diorama } from './render/scene'
import { buildPreset } from './templates/presets'
import { Panel, type ToolId } from './ui/panel'

const root = document.querySelector<HTMLElement>('#app')!
let world = buildPreset('forest')
const simulation = new Simulation(12)
let tool: ToolId = 'inspect'
let ecoMode: EcoMode = 'wild'
let lidState: LidState = 'closed'
let lightMode: LightMode = 'cycle'
let refresh = 0
let bgm!: AmbientBgm
const panel = new Panel(root, {
  preset(key) {
    world = buildPreset(key)
    world.ecoMode = ecoMode
    world.lid = lidState
    world.lightMode = lightMode
    world.atmosphere.syncLight(world)
    scene.setWorld(world)
    panel.inspect(world, null)
    panel.update(world)
    bgm.syncPreset(key)
  },
  tool(value) { tool = value },
  speed(value) { clock.setSpeed(value) },
  zoom(value) { scene.zoom(value) },
  reset() { scene.resetView() },
  bgmToggle() { bgm.toggle() },
  bgmTrack(track) { bgm.selectTrack(track) },
  bgmAutoSync() { bgm.toggleAutoSync() },
  bgmVolume(volume) { bgm.setVolume(volume) },
  ecoMode(mode) {
    ecoMode = mode
    world.ecoMode = mode
  },
  lid(state) {
    lidState = state
    world.lid = state
    panel.update(world)
  },
  lightMode(mode) {
    lightMode = mode
    world.lightMode = mode
    world.atmosphere.syncLight(world)
    panel.update(world)
  }
})
bgm = new AmbientBgm(snap => panel.updateBgm(snap))
panel.updateBgm(bgm.snapshot())
bgm.start()
const scene = new Diorama(panel.viewport, world)
type Hit = NonNullable<ReturnType<Diorama['pick']>>

function place(hit: Hit) {
  const { x, y, z, nx, ny, nz } = hit
  if (tool === 'inspect') return
  if (isSpecies(tool)) {
    spawnAgent(world, tool, x, y, z)
    return
  }
  let bx = x + nx, by = y + ny, bz = z + nz
  if (!world.inside(bx, by, bz) || world.get(bx, by, bz) !== Mat.Air) {
    bx = x; by = y + 1; bz = z
    while (by < world.sy && world.get(bx, by, bz) !== Mat.Air) by++
  }
  if (!world.inside(bx, by, bz)) return
  switch (tool) {
    case 'water': world.set(bx, by, bz, Mat.Water, 255); break
    case 'soil': world.set(bx, by, bz, Mat.Soil, 115, 100); break
    case 'seed': world.set(bx, by, bz, Mat.Stem, 64, 28); break
    case 'spore': world.set(bx, by, bz, Mat.Mycelium, 96, 30); break
  }
}

const viewport = panel.viewport
let pressed: { x: number, y: number, id: number } | null = null
let dragged = false
let hover: { x: number, y: number } | null = null
let hoverDirty = false
const onCanvas = (e: PointerEvent) => e.target instanceof HTMLCanvasElement
viewport.addEventListener('pointerdown', e => {
  if (!onCanvas(e) || e.button !== 0 || !e.isPrimary) { pressed = null; return }
  pressed = { x: e.clientX, y: e.clientY, id: e.pointerId }
  dragged = false
})
viewport.addEventListener('pointermove', e => {
  if (pressed && Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) > 5) dragged = true
  hover = onCanvas(e) ? { x: e.clientX, y: e.clientY } : null
  hoverDirty = true
})
viewport.addEventListener('pointerleave', () => {
  hover = null
  panel.inspect(world, null)
})
viewport.addEventListener('pointercancel', () => { pressed = null })
viewport.addEventListener('pointerup', e => {
  if (pressed && e.pointerId === pressed.id && !dragged && onCanvas(e) &&
      Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) <= 5) {
    const hit = scene.pick(e.clientX, e.clientY, tool === 'inspect')
    if (hit) {
      place(hit)
      panel.inspect(world, hit)
      panel.update(world)
    }
  }
  pressed = null
})

const clock = new Clock(simulation.ticksPerSecond, () => simulation.step(world), delta => {
  scene.render(delta)
  refresh += delta
  if (refresh >= 0.25) {
    panel.update(world)
    refresh = 0
    hoverDirty = true
  }
  if (hoverDirty) {
    panel.inspect(world, hover ? scene.pick(hover.x, hover.y, true) : null)
    hoverDirty = false
  }
})
panel.update(world)
clock.start()
