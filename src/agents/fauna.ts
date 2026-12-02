import type { World } from '../core/world'
import { Mat, materials } from '../materials/registry'
import { mix } from '../materials/ecology'

export type Species = 'isopod' | 'earthworm' | 'aphid' | 'snail' | 'spider' | 'frog'
export type State = 'idle' | 'foraging' | 'hunting' | 'fleeing' | 'resting'

export const MAX_TOTAL_AGENTS = 190

// Durations are in actions of the individual, not render frames or wall time.
export const traits = {
  isopod:    { interval: 6, cost: 0.23, lifespan: 740, brood: 56, threshold: 76, cap: 26 },
  earthworm: { interval: 8, cost: 0.28, lifespan: 820, brood: 70, threshold: 80, cap: 22 },
  aphid:     { interval: 4, cost: 0.18, lifespan: 560, brood: 22, threshold: 72, cap: 48 },
  snail:     { interval: 9, cost: 0.24, lifespan: 690, brood: 58, threshold: 82, cap: 6 },
  spider:    { interval: 4, cost: 0.23, lifespan: 1000, brood: 102, threshold: 80, cap: 6 },
  frog:      { interval: 4, cost: 0.28, lifespan: 950, brood: 85, threshold: 72, cap: 3 },
}

// Strike odds, meal size and post-meal digestion (actions) of the two predators.
export const hunting = {
  spider: { radius: 6, reach: 2, leap: 2, strike: 0.56, meal: 38, digest: 34 },
  frog:   { radius: 7, reach: 2, leap: 2, strike: 0.64, meal: 36, digest: 36 },
}

const hypoxiaFloor: Record<Species, number> = {
  frog: 0.102,
  spider: 0.088,
  aphid: 0.080,
  snail: 0.080,
  isopod: 0.078,
  earthworm: 0.068,
}

const droughtSensitivity: Record<Species, number> = {
  frog: 34,
  aphid: 24,
  isopod: 38,
  snail: 22,
  spider: 14,
  earthworm: 0,
}

const sparseBreeding = 15
export const disperse = { below: 45, radius: 16 }
// In Gentle mode, hungry predators switch to sit-and-wait ambush and burn less energy.
export const ambush = { below: 30, activity: 0.5 }
// In Gentle mode, hunters ignore a prey species while fewer than this many remain.
export const preySwitch: Partial<Record<Species, number>> = { aphid: 10, isopod: 4, spider: 4, earthworm: 3 }

export function isSpecies(value: string): value is Species { return Object.hasOwn(traits, value) }
function green(id: Mat) { return id === Mat.Stem || id === Mat.Leaf || id === Mat.Moss }
function snailFood(id: Mat) { return green(id) || id === Mat.Mushroom || id === Mat.Mycelium }
function litter(id: Mat) { return id === Mat.OrganicMatter }
function fungal(id: Mat) { return id === Mat.Mycelium }
function predator(a: Agent) { return a.kind === 'frog' || a.kind === 'spider' }

function footing(w: World, x: number, y: number, z: number, amphibious = false) {
  if (y <= 0 || !w.inside(x, y, z) || w.get(x, y, z) !== Mat.Air) return false
  const floor = w.get(x, y - 1, z)
  return materials[floor].solid || (amphibious && floor === Mat.Water)
}

function nearestLevel(w: World, x: number, y: number, z: number, soil = false) {
  const valid = (by: number) => soil ? w.get(x, by, z) === Mat.Soil : footing(w, x, by, z)
  for (let d = 0; d < w.sy; d++) {
    if (valid(y + d)) return y + d
    if (d && valid(y - d)) return y - d
  }
  return -1
}

function touching(w: World, i: number, matches: (id: Mat) => boolean) {
  const start = Math.floor(w.random() * 6)
  for (let n = 0; n < 6; n++) {
    const j = w.neighbor(i, (start + n) % 6)
    if (j >= 0 && matches(w.materialId[j])) return j
  }
  return -1
}

function coverCounts(w: World, a: Agent) {
  const i = w.index(a.x, a.y, a.z)
  let flora = 0, stones = 0
  for (let f = 0; f < 6; f++) {
    const j = w.neighbor(i, f)
    if (j < 0) continue
    const m = w.materialId[j]
    if (green(m)) flora++
    else if (m === Mat.Stone) stones++
  }
  const stoneAbove = a.y + 1 < w.sy && w.get(a.x, a.y + 1, a.z) === Mat.Stone
  return { i, flora, stones, stoneAbove }
}

function denseCover(w: World, a: Agent) {
  if (a.kind !== 'aphid' && a.kind !== 'isopod') return false
  const { flora, stones, stoneAbove } = coverCounts(w, a)
  return flora >= 3 || (stoneAbove && stones >= 2)
}

function mediumCover(w: World, a: Agent) {
  if (a.kind !== 'aphid' && a.kind !== 'isopod') return false
  return coverCounts(w, a).flora >= 2
}

function inRefuge(w: World, a: Agent) {
  if (a.kind !== 'aphid' && a.kind !== 'isopod') return false
  const { i, flora, stones } = coverCounts(w, a)
  return flora >= 1 || !w.illuminated(i) || stones >= 2
}

function population(w: World, kind: Species) {
  let count = 0
  for (const a of w.agents) if (a.alive && a.kind === kind) count++
  return count
}

const dx = [1, 0, -1, 0], dz = [0, 1, 0, -1]
const ring = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]]
const groundSteps = [0, 1, -1, -2], hopSteps = [0, 1, -1, 2, -2, -3]

export class Agent {
  readonly maxEnergy = 100
  readonly maxAge: number
  energy: number
  age: number
  reproCooldown: number
  state: State = 'idle'
  facing: number
  alive = true
  digestion = 0
  // Mineral mass is independent of metabolic energy. Birth and predation transfer it.
  private minerals = 32
  private delay: number
  private surfaceRest = 0
  private dormantTicks = 0
  private missedPrey?: Agent
  private retryAfter = 0

  constructor(readonly kind: Species, public x: number, public y: number, public z: number, w: World) {
    const t = traits[kind]
    this.maxAge = Math.round(t.lifespan * (0.8 + 0.4 * w.random()))
    this.age = Math.floor(w.random() * this.maxAge * 0.27)
    this.energy = 56 + w.random() * 20
    this.reproCooldown = Math.floor(w.random() * t.brood)
    this.delay = Math.floor(w.random() * t.interval)
    this.facing = w.random() * 2 * Math.PI
  }

  step(w: World) {
    if (!this.alive || this.delay-- > 0) return
    const t = traits[this.kind]
    const wild = w.ecoMode === 'wild'
    const envScale = wild ? 1.0 : 0.25
    this.delay = t.interval - 1 + Math.floor(w.random() * 3)
    this.age++
    if (this.reproCooldown) this.reproCooldown--

    const dormant = this.kind === 'snail' && w.atmosphere.humidity < 0.52
    if (dormant) this.dormantTicks++
    else this.dormantTicks = 0

    const activity = dormant ? 0.1 : this.digestion ? 0.65 :
      (!wild && predator(this) && this.energy < ambush.below ? ambush.activity : 1)
    let drain = t.cost * activity

    // Atmospheric hypoxia & hypercapnia stress + staged suffocation.
    const o2 = w.atmosphere.o2
    const co2 = w.atmosphere.co2
    if (o2 < 0.15 || co2 > 0.028) {
      drain += (Math.max(0, 0.15 - o2) * 20 + Math.max(0, co2 - 0.028) * 45) * envScale
    }
    const floor = wild ? hypoxiaFloor[this.kind] : 0.04
    if (o2 < floor) {
      drain += ((floor - o2) * 160 + 4.5) * (wild ? 1 : 0.35)
    }

    // Prolonged drought / low-humidity dehydration.
    const hum = w.atmosphere.humidity
    if (hum < 0.44) {
      const sens = this.kind === 'snail'
        ? (this.dormantTicks > 35 ? droughtSensitivity.snail : 2)
        : droughtSensitivity[this.kind]
      drain += (0.44 - hum) * sens * envScale
      if (hum < 0.36 && sens >= 12) drain += 2.8 * envScale
    }
    if (this.kind === 'earthworm') {
      const cell = w.index(this.x, this.y, this.z)
      const soilDryThresh = 55
      const inDrySoil = w.materialId[cell] === Mat.Soil && w.moisture[cell] < soilDryThresh
      const exposedDry = w.materialId[cell] !== Mat.Soil && hum < 0.45
      if (inDrySoil) drain += (1.4 + (soilDryThresh - w.moisture[cell]) * 0.08) * envScale
      else if (exposedDry) drain += 2.6 * envScale
    }

    this.energy = Math.max(0, this.energy - drain)
    w.atmosphere.exchange(w, false)
    if (this.energy <= 0 || this.age >= this.maxAge) {
      this.die(w)
      return
    }

    if (this.kind !== 'earthworm' && !footing(w, this.x, this.y, this.z, this.kind === 'frog')) {
      const y = nearestLevel(w, this.x, this.y, this.z)
      // Flooded or buried with no shelf in this column: hop to a dry one nearby.
      if (y >= 0) this.y = y
      else this.leap(w, this, 2)
    }
    if (dormant || this.digestion > 0) {
      this.state = 'resting'
      if (this.digestion) this.digestion--
      return
    }
    if (this.kind === 'earthworm') this.burrow(w)
    else if (predator(this)) {
      if (this.kind === 'frog' || !this.evade(w)) this.hunt(w)
    }
    // Hunger overrides fear: starving grazers keep feeding under threat.
    else if (this.energy < 30 || !this.evade(w)) this.forage(w)

    const breedDiscount = wild ? 0 : sparseBreeding
    const heirBonus = !wild && this.age > this.maxAge * 0.75 ? 1 : 0
    if (this.state !== 'fleeing' && this.energy >= t.threshold - breedDiscount && !this.reproCooldown &&
        this.age >= this.maxAge * 0.06 && this.minerals >= 12 && w.agents.length < MAX_TOTAL_AGENTS) {
      const size = population(w, this.kind), density = Math.min(1, size / t.cap)
      if (size >= t.cap + heirBonus) this.reproCooldown = t.brood
      else if (this.energy >= t.threshold - breedDiscount * (1 - density)) this.reproduce(w, density)
    }
  }

  private moveTo(x: number, y: number, z: number) {
    if (x !== this.x || z !== this.z) this.facing = Math.atan2(x - this.x, z - this.z)
    this.x = x; this.y = y; this.z = z
  }

  // Four local steps, randomized tie breaks. A frog patrolling without prey
  // favours wet banks and foliage, while a fleeing insect runs away from its threat.
  private walk(w: World, tx = this.x, tz = this.z, away = false, ty = this.y) {
    let best = -Infinity, bx = this.x, by = this.y, bz = this.z
    const start = Math.floor(w.random() * 4)
    for (let n = 0; n < 4; n++) {
      const d = (start + n) % 4, x = this.x + dx[d], z = this.z + dz[d]
      for (const dy of predator(this) || this.kind === 'aphid' ? hopSteps : groundSteps) {
        const y = this.y + dy
        if (!footing(w, x, y, z, this.kind === 'frog')) continue
        let score = (dx[d] * (tx - this.x) + dz[d] * (tz - this.z)) * (away ? -1 : 1) + w.random()
        if (this.state === 'hunting') score -= Math.abs(y - ty) * 0.65
        if (this.state === 'idle') {
          score += 0.45 * (dx[d] * Math.sin(this.facing) + dz[d] * Math.cos(this.facing))
        }
        if (this.kind === 'frog' && this.state === 'idle') {
          const floor = w.index(x, y - 1, z)
          score += w.moisture[floor] / 800 + (green(w.materialId[floor]) ? 0.15 : 0)
          if (w.nearby(floor, Mat.Water) >= 0) score += 0.25
        }
        if (score > best) { best = score; bx = x; by = y; bz = z }
        break
      }
    }
    // Boxed in by litter, water or a ledge: clamber to the best nearby shelf.
    if (best === -Infinity) this.leap(w, { x: tx, y: ty, z: tz }, 1)
    else this.moveTo(bx, by, bz)
  }

  private evade(w: World) {
    if (this.kind === 'snail') return false
    const danger = w.findNearestAgent(this.x, this.y, this.z, 3,
      a => predator(a) && (this.kind !== 'spider' || a.kind === 'frog') &&
        (this.kind === 'isopod' || !a.digestion))
    if (!danger) return false
    if (this.kind === 'isopod') this.state = 'resting'
    else {
      this.state = 'fleeing'
      this.walk(w, danger.x, danger.z, true)
    }
    return true
  }

  private forage(w: World) {
    const matches = this.kind === 'isopod' ? litter : this.kind === 'snail' ? snailFood : green
    const i = w.index(this.x, this.y, this.z)
    let food = touching(w, i, matches)
    if (food < 0 && this.kind === 'isopod' && (w.atmosphere.humidity > 0.78 || w.counts[Mat.Mycelium] > 20)) {
      food = touching(w, i, fungal)
    }
    this.state = 'foraging'
    if (food >= 0 && this.energy >= 98) {
      this.state = 'idle'
      if (w.random() < 0.10) this.walk(w)
      return
    }
    if (food >= 0) {
      if (this.kind === 'isopod') this.eatLitter(w, food)
      else {
        const absorbed = Math.min(2, w.nutrients[food], 64 - this.minerals)
        this.minerals += absorbed
        w.nutrients[food] -= absorbed
        this.energy = Math.min(100, this.energy + (this.kind === 'snail' ? 5 : 4))
        // Grazing noticeably damages flora/fungi so herbivore overpopulation can strip plants.
        const prevMeta = w.meta[food]
        const nextMeta = Math.min(250, prevMeta + (this.kind === 'snail' ? 11 : 8))
        w.meta[food] = nextMeta
        if ((prevMeta >> 4) !== (nextMeta >> 4)) w.revision++
        if (nextMeta >= 175 || (nextMeta >= 100 && w.random() < (nextMeta - 90) / 300)) {
          w.write(food, Mat.OrganicMatter, w.moisture[food], Math.max(4, w.nutrients[food]))
        }
      }
      return
    }
    // A starving aphid grows wings (an alate) and flies to distant foliage.
    if (this.kind === 'aphid' && (this.energy < 62 || w.random() < 0.3) && this.fly(w)) return
    const target = w.sampleVoxel(this.x, this.y, this.z, 4,
      this.kind === 'isopod' && (w.atmosphere.humidity > 0.78 || w.counts[Mat.Mycelium] > 20)
        ? id => litter(id) || fungal(id)
        : matches)
    if (target >= 0) this.walk(w, target % w.sx, Math.floor(target / w.sx) % w.sz)
    else { this.state = 'idle'; this.walk(w) }
  }

  private fly(w: World) {
    let leaf = w.sampleVoxel(this.x, this.y, this.z, 8, green)
    if (leaf < 0) {
      // Also search upward into tall tree canopies when floor moss is depleted.
      for (let n = 0; n < 24; n++) {
        const rx = Math.floor(w.random() * w.sx)
        const ry = Math.floor(w.random() * w.sy)
        const rz = Math.floor(w.random() * w.sz)
        if (green(w.get(rx, ry, rz))) { leaf = w.index(rx, ry, rz); break }
      }
    }
    if (leaf < 0) return false
    const x = leaf % w.sx, z = Math.floor(leaf / w.sx) % w.sz
    const y = nearestLevel(w, x, Math.floor(leaf / w.layer) + 1, z)
    if (y < 0) return false
    this.moveTo(x, y, z)
    this.state = 'foraging'
    return true
  }

  private eatLitter(w: World, food: number) {
    let available = w.organicNutrients(food)
    const uptake = Math.min(3, available, 64 - this.minerals)
    this.minerals += uptake
    available -= uptake
    let soil = w.nearby(food, Mat.Soil)
    if (soil < 0) soil = w.nearby(w.index(this.x, this.y, this.z), Mat.Soil)
    if (soil >= 0) {
      const returned = Math.min(16, 255 - w.nutrients[soil], available)
      w.nutrients[soil] += returned
      available -= returned
    }
    const wetBonus = w.moisture[food] >= 12 ? 9 : 3
    this.energy = Math.min(100, this.energy + wetBonus)
    const wet = w.moisture[food]
    w.write(food, available ? Mat.OrganicMatter : wet ? Mat.Water : Mat.Air, wet, available, w.meta[food])
  }

  private burrow(w: World) {
    const i = w.index(this.x, this.y, this.z)
    this.state = 'foraging'
    if (w.materialId[i] === Mat.Soil && w.moisture[i] > 225) {
      // A water column can cover the flooded burrow; also try the four banks.
      for (let d = -1; d < 4; d++) {
        const x = this.x + (dx[d] ?? 0), z = this.z + (dz[d] ?? 0)
        for (let y = this.y + 1; y < w.sy; y++) {
          if (!footing(w, x, y, z)) continue
          this.moveTo(x, y, z)
          this.surfaceRest = 4
          this.state = 'fleeing'
          return
        }
      }
    }
    if (footing(w, this.x, this.y, this.z) && this.surfaceRest > 0) {
      this.surfaceRest--
      this.state = 'resting'
      this.walk(w)
      return
    }
    const j = w.nearby(i, Mat.Soil)
    if (w.materialId[i] === Mat.Soil) {
      if (j >= 0) {
        mix(w, w.moisture, i, j, 2)
        mix(w, w.nutrients, i, j, 2)
      }
      const food = w.nearby(i, Mat.OrganicMatter)
      if (food >= 0 && this.energy < 96) this.eatLitter(w, food)
      else if (w.nutrients[i] && this.energy < 95) {
        // A worm retains some soil nutrients and excretes the rest in its tunnel.
        const retained = Math.min(1, 64 - this.minerals)
        if (retained || (j >= 0 && w.nutrients[j] < 255)) {
          w.nutrients[i]--
          if (retained) this.minerals++
          else w.nutrients[j]++
          this.energy = Math.min(100, this.energy + 2)
        }
      }
    }
    if (j >= 0) this.moveTo(j % w.sx, Math.floor(j / w.layer), Math.floor(j / w.sx) % w.sz)
    else this.walk(w)
  }

  private hunt(w: World) {
    const frog = this.kind === 'frog', h = hunting[this.kind as 'spider' | 'frog'], radius = h.radius
    const wild = w.ecoMode === 'wild'
    if (w.ticks >= this.retryAfter) this.missedPrey = undefined
    const scarce = new Set<Species>()
    if (!wild) {
      for (const kind in preySwitch) {
        if (population(w, kind as Species) <= preySwitch[kind as Species]!) scarce.add(kind as Species)
      }
    }
    const edible = (a: Agent) => a !== this.missedPrey && !scarce.has(a.kind) && (
      a.kind === 'aphid' ||
      (a.kind === 'isopod' && (frog || a.age < a.maxAge * 0.18)) ||
      (frog && (
        (a.kind === 'spider' && this.energy < 28) ||
        (a.kind === 'snail' && a.state !== 'resting' && this.energy < 62) ||
        (a.kind === 'earthworm' && footing(w, a.x, a.y, a.z))
      ))
    ) && !(frog && denseCover(w, a))

    // Cover halves the distance at which a hunter notices its prey.
    const prey = w.findNearestAgent(this.x, this.y, this.z, radius, (a, distance) =>
      edible(a) && (distance <= radius * radius / 4 || !inRefuge(w, a)))
    if (!prey) {
      this.state = 'idle'
      // A hungry hunter disperses towards distant prey; spiders patrol foliage or drop from ledges.
      const cue = this.energy < disperse.below && w.findNearestAgent(this.x, this.y, this.z, disperse.radius, edible)
      if (cue) { this.leap(w, cue); return }
      const cover = frog ? -1 : w.sampleVoxel(this.x, this.y, this.z, 5, green)
      if (cover >= 0) this.walk(w, cover % w.sx, Math.floor(cover / w.sx) % w.sz)
      else if (!frog && w.random() < 0.5) this.leap(w, { x: this.x, y: this.y - 3, z: this.z })
      else this.walk(w)
      return
    }
    this.state = 'hunting'
    if (!this.withinReach(prey)) this.leap(w, prey)
    if (!this.withinReach(prey)) return
    if (frog && denseCover(w, prey)) return

    let chance = h.strike
    if (prey.kind === 'spider') chance *= 0.15
    if (prey.kind !== 'spider' && frog && mediumCover(w, prey)) chance *= 0.4
    if (prey.kind === 'snail') chance *= 0.32
    if (denseCover(w, prey)) chance *= 0.35
    else if (inRefuge(w, prey)) chance *= 0.5
    if (prey.kind === 'isopod' && prey.state === 'resting') chance *= 0.3
    if (w.random() >= chance) {
      // A missed pounce costs another approach, especially against a curled isopod.
      this.missedPrey = prey
      this.retryAfter = w.ticks + traits[this.kind].interval * 4
      return
    }

    prey.alive = false
    w.predations++
    this.energy = Math.min(100, this.energy + (prey.kind === 'snail' ? 28 : h.meal))
    const uptake = Math.min(64 - this.minerals, prey.minerals)
    this.minerals += uptake
    prey.minerals -= uptake
    if (prey.minerals) prey.die(w)
    if (this.energy >= 75) {
      this.digestion = h.digest
      this.state = 'resting'
    }
  }

  // Hunters jump between nearby shelves (spider 2 cells, frog 1) to close in,
  // checking only the footing of the few cells in range.
  private leap(w: World, target: { x: number, y: number, z: number },
               range = hunting[this.kind as 'spider' | 'frog'].leap) {
    const amphibious = this.kind === 'frog'
    let best = Infinity, bx = this.x, by = this.y, bz = this.z
    for (let x = this.x - range; x <= this.x + range; x++) {
      for (let z = this.z - range; z <= this.z + range; z++) {
        for (let y = this.y - 3; y <= this.y + 3; y++) {
          if ((x === this.x && z === this.z) || !footing(w, x, y, z, amphibious)) continue
          const d = (target.x - x) ** 2 + (target.y - y) ** 2 * 1.5 + (target.z - z) ** 2 + w.random() * 0.5
          if (d < best) { best = d; bx = x; by = y; bz = z }
        }
      }
    }
    this.moveTo(bx, by, bz)
  }

  // Both hunters strike prey within one (diagonal) cell.
  private withinReach(prey: Agent) {
    const d = (prey.x - this.x) ** 2 + (prey.y - this.y) ** 2 + (prey.z - this.z) ** 2
    return d <= hunting[this.kind as 'spider' | 'frog'].reach
  }

  private die(w: World) {
    this.alive = false
    let i = w.index(this.x, this.y, this.z)
    const above = w.neighbor(i, 3)
    if (w.materialId[i] !== Mat.Air && above >= 0 && w.materialId[above] === Mat.Air) i = above
    w.write(i, Mat.OrganicMatter, w.moisture[i], w.organicNutrients(i) + this.minerals)
    this.minerals = 0
  }

  private reproduce(w: World, density: number) {
    const amphibious = this.kind === 'frog', start = Math.floor(w.random() * 8)
    // Burrowers use the six faces of soil; surface fauna try the eight
    // surrounding columns at the nearest walkable shelf, then their own tile.
    for (let n = 0; n <= 8; n++) {
      let x = this.x, y = this.y, z = this.z
      if (this.kind === 'earthworm') {
        if (n >= 6) return
        const j = w.neighbor(w.index(x, y, z), (start + n) % 6)
        if (j < 0 || w.materialId[j] !== Mat.Soil) continue
        x = j % w.sx; y = Math.floor(j / w.layer); z = Math.floor(j / w.sx) % w.sz
      } else if (n < 8) {
        const d = (start + n) % 8
        x += ring[d][0]; z += ring[d][1]
        const dy = groundSteps.find(dy => footing(w, x, this.y + dy, z, amphibious))
        if (dy === undefined) continue
        y += dy
      }
      if (n < 8 && w.findNearestAgent(x, y, z, 0, () => true)) continue
      const baby = new Agent(this.kind, x, y, z, w)
      baby.age = 0
      baby.energy = this.energy *= 0.5
      baby.minerals = Math.floor(this.minerals / 2)
      this.minerals -= baby.minerals
      const crowding = this.kind === 'aphid' ? 10 : 2
      baby.reproCooldown = this.reproCooldown = Math.round(traits[this.kind].brood * (1 + crowding * density ** 2))
      w.agents.push(baby)
      w.births++
      return
    }
  }
}

export function spawnAgent(w: World, kind: Species, x: number, y: number, z: number): boolean {
  x = Math.floor(x); y = Math.floor(y); z = Math.floor(z)
  if (!w.inside(x, y, z) || w.agents.length >= MAX_TOTAL_AGENTS) return false
  if (w.ecoMode === 'gentle' && population(w, kind) >= traits[kind].cap) return false
  // Brush and preset placement may search the nearest bank; per-action senses never do.
  for (let r = 0; r < Math.max(w.sx, w.sz); r++) {
    for (let bz = Math.max(0, z - r); bz <= Math.min(w.sz - 1, z + r); bz++) {
      for (let bx = Math.max(0, x - r); bx <= Math.min(w.sx - 1, x + r); bx++) {
        if (Math.max(Math.abs(bx - x), Math.abs(bz - z)) !== r) continue
        const by = nearestLevel(w, bx, y, bz, kind === 'earthworm')
        if (by < 0) continue
        w.agents.push(new Agent(kind, bx, by, bz, w))
        w.revision++
        return true
      }
    }
  }
  return false
}
