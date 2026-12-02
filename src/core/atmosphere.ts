import type { World } from './world'
import { Mat } from '../materials/registry'

export const AMBIENT_HUMIDITY = 0.33
export const AMBIENT_O2 = 0.209
export const AMBIENT_CO2 = 0.0004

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
    const headroom = Math.max(0, Math.floor((1 - this.humidity) * capacity))
    const amount = Math.min(requested, world.moisture[i], world.lid === 'open' ? requested : headroom)
    if (amount <= 0) return
    if (world.lid === 'closed') {
      this.humidity = Math.min(1, this.humidity + amount / capacity)
    }
    // When lid === 'open', evaporated moisture escapes directly into room air.
    world.moisture[i] -= amount
    if (world.materialId[i] === Mat.Water && world.moisture[i] === 0) world.dryWaterCell(i)
    else world.revision++
  }

  exchange(world: World, photosynthesis: boolean, weight = 1) {
    const base = photosynthesis
      ? (0.18 + this.co2 * 52) / world.volume
      : (0.046 * weight) / world.volume
    const delta = Math.min(base, photosynthesis ? this.co2 : this.o2)
    if (delta <= 0) return
    this.co2 += photosynthesis ? -delta : delta
    this.o2 += photosynthesis ? delta : -delta
  }

  syncLight(world: World) {
    if (world.lightMode === 'on') {
      this.light = this.transmission
    } else if (world.lightMode === 'dark') {
      this.light = 0
    } else {
      this.light = this.transmission * Math.max(0, Math.sin(this.lightCycle * 2 * Math.PI))
    }
  }

  advance(world: World) {
    this.lightCycle = (this.lightCycle + 1 / 2400) % 1
    this.syncLight(world)

    const capacity = this.capacity(world)
    if (world.lid === 'open') {
      this.humidity += (AMBIENT_HUMIDITY - this.humidity) * 0.0085
      this.o2 += (AMBIENT_O2 - this.o2) * 0.024
      this.co2 += (AMBIENT_CO2 - this.co2) * 0.024
    } else {
      // Closed lid condenses vapour down to the temperature-driven saturation threshold.
      // Constant lamp ('on') warms the glass slightly, allowing higher humidity buildup.
      const span = world.lightMode === 'on' ? 0.18 : 0.12
      const threshold = 0.70 + span * this.light
      const dew = Math.min(72, Math.floor((this.humidity - threshold) * capacity))
      if (dew >= 12) {
        const i = (world.sy - 1) * world.layer + Math.floor(world.random() * world.layer)
        if (world.materialId[i] === Mat.Air) {
          this.humidity = Math.max(0, this.humidity - dew / capacity)
          world.write(i, Mat.Water, dew)
        }
      }
    }

    const baseSamples = Math.max(1, Math.ceil(world.layer / 32))
    const samples = world.lid === 'open' ? baseSamples * 4 : baseSamples
    for (let n = 0; n < samples; n++) {
      const col = Math.floor(world.random() * world.layer)
      for (let i = col + world.volume - world.layer; i >= 0; i -= world.layer) {
        if (world.materialId[i] === Mat.Air) continue
        const evapChance = world.lid === 'open' ? 0.65 + 0.35 * this.light : this.light
        if (evapChance > world.random() && world.moisture[i] > 0) {
          this.evaporate(world, i, world.lid === 'open' ? 3 : 1)
        }
        break
      }
    }
  }
}
