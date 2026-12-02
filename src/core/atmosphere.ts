import type { World } from './world'
import { Mat } from '../materials/registry'

export class Atmosphere {
  humidity = 0.73
  co2 = 0.0013
  o2 = 0.208
  transmission = 1
  lightCycle = 0.28
  light = 0.98

  capacity(world: World) { return Math.max(400, world.layer * 12) }

  evaporate(world: World, i: number, requested: number) {
    const capacity = this.capacity(world)
    const amount = Math.min(requested, world.moisture[i], Math.floor((1 - this.humidity) * capacity))
    if (amount <= 0) return
    this.humidity += amount / capacity
    world.moisture[i] -= amount
    if (world.materialId[i] === Mat.Water && world.moisture[i] === 0) world.write(i, Mat.Air)
    else world.revision++
  }

  exchange(world: World, photosynthesis: boolean) {
    const delta = Math.min(0.002 / world.volume, photosynthesis ? this.co2 : this.o2)
    this.co2 += photosynthesis ? -delta : delta
    this.o2 += photosynthesis ? delta : -delta
  }

  advance(world: World) {
    this.lightCycle = (this.lightCycle + 1 / 2400) % 1
    this.light = this.transmission * Math.max(0, Math.sin(this.lightCycle * 2 * Math.PI))
    // A cooling lid condenses vapour at lower humidity during the night.
    const threshold = 0.72 + 0.13 * this.light
    const capacity = this.capacity(world)
    const dew = Math.min(72, Math.floor((this.humidity - threshold) * capacity))
    if (dew >= 12) {
      const i = (world.sy - 1) * world.layer + Math.floor(world.random() * world.layer)
      if (world.materialId[i] === Mat.Air) {
        this.humidity -= dew / capacity
        world.write(i, Mat.Water, dew)
      }
    }
    const samples = Math.max(1, Math.ceil(world.layer / 32))
    for (let n = 0; n < samples; n++) {
      const col = Math.floor(world.random() * world.layer)
      for (let i = col + world.volume - world.layer; i >= 0; i -= world.layer) {
        if (world.materialId[i] === Mat.Air) continue
        if (this.light > world.random() && world.moisture[i] > 0) this.evaporate(world, i, 1)
        break
      }
    }
  }
}
