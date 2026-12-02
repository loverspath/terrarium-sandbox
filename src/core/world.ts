import type { Agent } from '../agents/fauna'
import { Mat, materials } from '../materials/registry'
import { Atmosphere } from './atmosphere'

export class World {
  readonly volume: number
  readonly layer: number
  readonly materialId: Uint8Array
  readonly moisture: Uint8Array
  readonly nutrients: Uint8Array
  readonly meta: Uint8Array
  readonly counts = new Uint32Array(256)
  readonly agents: Agent[] = []
  readonly atmosphere = new Atmosphere()
  revision = 0
  ticks = 0
  private state: number

  constructor(readonly sx = 32, readonly sy = 24, readonly sz = 32, seed = 1) {
    if (![sx, sy, sz].every(n => Number.isSafeInteger(n) && n > 0)) {
      throw new RangeError('Grid dimensions must be positive integers')
    }
    this.layer = sx * sz
    this.volume = this.layer * sy
    this.materialId = new Uint8Array(this.volume)
    this.moisture = new Uint8Array(this.volume)
    this.nutrients = new Uint8Array(this.volume)
    this.meta = new Uint8Array(this.volume)
    this.counts[Mat.Air] = this.volume
    this.state = seed >>> 0 || 1
  }

  random() {
    let s = this.state
    s ^= s << 13
    s ^= s >>> 17
    s ^= s << 5
    this.state = s >>> 0
    return this.state / 4294967296
  }

  inside(x: number, y: number, z: number) {
    return x >= 0 && x < this.sx && y >= 0 && y < this.sy && z >= 0 && z < this.sz
  }

  index(x: number, y: number, z: number) { return x + this.sx * z + this.layer * y }

  get(x: number, y: number, z: number): Mat {
    return this.inside(x, y, z) ? this.materialId[this.index(x, y, z)] : Mat.Air
  }

  set(x: number, y: number, z: number, id: Mat, moisture = 0, nutrients = 0, meta = 0) {
    if (this.inside(x, y, z)) this.write(this.index(x, y, z), id, moisture, nutrients, meta)
  }

  write(i: number, id: Mat, moisture = 0, nutrients = 0, meta = 0) {
    const old = this.materialId[i]
    if (old !== id) {
      this.counts[old]--
      this.counts[id]++
      this.materialId[i] = id
    }
    this.moisture[i] = byte(id === Mat.Water && moisture === 0 ? 255 : moisture)
    this.nutrients[i] = byte(nutrients)
    this.meta[i] = byte(meta)
    this.revision++
  }

  // Direction pairs are opposite faces. The bounds checks prevent row wrapping.
  neighbor(i: number, face: number): number {
    switch (face) {
      case 0: return i % this.sx > 0 ? i - 1 : -1
      case 1: return i % this.sx < this.sx - 1 ? i + 1 : -1
      case 2: return i >= this.layer ? i - this.layer : -1
      case 3: return i + this.layer < this.volume ? i + this.layer : -1
      case 4: return i % this.layer >= this.sx ? i - this.sx : -1
      default: return i % this.layer < this.layer - this.sx ? i + this.sx : -1
    }
  }

  illuminated(i: number) {
    for (i += this.layer; i < this.volume; i += this.layer) {
      if (materials[this.materialId[i]].opacity >= 1) return false
    }
    return true
  }

  nearby(i: number, id: Mat): number {
    const start = Math.floor(this.random() * 6)
    for (let k = 0; k < 6; k++) {
      const j = this.neighbor(i, (start + k) % 6)
      if (j >= 0 && this.materialId[j] === id) return j
    }
    return -1
  }
}

export function byte(n: number) { return Math.min(255, Math.max(0, Math.round(n))) }
