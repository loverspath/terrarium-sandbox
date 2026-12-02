import type { World } from '../core/world'
import { Mat, materials } from '../materials/registry'
import { mix } from '../materials/ecology'

export type Species = 'isopod' | 'earthworm'

export abstract class Agent {
  abstract readonly kind: Species
  protected delay = 0
  constructor(public x: number, public y: number, public z: number) {}
  abstract step(world: World): void

  protected breathe(w: World) { w.atmosphere.exchange(w, false) }
}

function footing(w: World, x: number, y: number, z: number) {
  return y > 0 && w.inside(x, y, z) && w.get(x, y, z) === Mat.Air && materials[w.get(x, y - 1, z)].solid
}

class Isopod extends Agent {
  readonly kind = 'isopod' as const
  step(w: World) {
    if (this.delay-- > 0) return
    this.delay = 4 + Math.floor(w.random() * 6)
    this.breathe(w)
    const i = w.index(this.x, this.y, this.z)
    const food = w.nearby(i, Mat.OrganicMatter)
    if (food >= 0) {
      const soil = w.nearby(food, Mat.Soil)
      if (soil >= 0 && w.nutrients[soil] < 244) {
        w.nutrients[soil] = Math.min(255, w.nutrients[soil] + 12 + w.nutrients[food])
        // Residual water stays in the jar.
        const wet = w.moisture[food]
        w.write(food, wet ? Mat.Water : Mat.Air, wet)
      }
    }
    const start = Math.floor(w.random() * 4)
    for (let k = 0; k < 4; k++) {
      const face = (start + k) % 4
      const x = this.x + (face === 0 ? 1 : face === 1 ? -1 : 0)
      const z = this.z + (face === 2 ? 1 : face === 3 ? -1 : 0)
      for (let dy = 1; dy >= -1; dy--) {
        if (!footing(w, x, this.y + dy, z)) continue
        this.x = x; this.y += dy; this.z = z
        return
      }
    }
    // A brush or flowing water may have covered the occupied cell.
    if (!footing(w, this.x, this.y, this.z)) {
      const y = surface(w, this.x, this.y, this.z)
      if (y >= 0) this.y = y
    }
  }
}

class Earthworm extends Agent {
  readonly kind = 'earthworm' as const
  step(w: World) {
    if (this.delay-- > 0) return
    this.delay = 6 + Math.floor(w.random() * 7)
    const i = w.index(this.x, this.y, this.z)
    const j = w.nearby(i, Mat.Soil)
    if (j < 0) return
    if (w.materialId[i] === Mat.Soil) {
      mix(w, w.moisture, i, j, 2)
      mix(w, w.nutrients, i, j, 2)
    }
    this.x = j % w.sx
    this.y = Math.floor(j / w.layer)
    this.z = Math.floor(j / w.sx) % w.sz
    this.breathe(w)
  }
}

function surface(w: World, x: number, y: number, z: number) {
  for (let d = 0; d < w.sy; d++) {
    if (footing(w, x, y + d, z)) return y + d
    if (d && footing(w, x, y - d, z)) return y - d
  }
  return -1
}

export function spawnAgent(w: World, kind: Species, x: number, y: number, z: number): boolean {
  x = Math.floor(x); y = Math.floor(y); z = Math.floor(z)
  if (!w.inside(x, y, z)) return false
  // Dropping terrestrial fauna into a pool places them on the nearest viable bank.
  const maxRadius = Math.max(w.sx, w.sz)
  for (let r = 0; r < maxRadius; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue
        const bx = x + dx, bz = z + dz
        if (!w.inside(bx, y, bz)) continue
        let by = -1
        if (kind === 'isopod') {
          by = surface(w, bx, y, bz)
        } else {
          for (let d = 0; d < w.sy && by < 0; d++) {
            if (w.get(bx, y - d, bz) === Mat.Soil) by = y - d
            else if (w.get(bx, y + d, bz) === Mat.Soil) by = y + d
          }
        }
        if (by < 0) continue
        w.agents.push(kind === 'isopod' ? new Isopod(bx, by, bz) : new Earthworm(bx, by, bz))
        w.revision++
        return true
      }
    }
  }
  return false
}
