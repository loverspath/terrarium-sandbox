import { World } from './world'
import { Mat, materials } from '../materials/registry'

export class Simulation {
  private waterStamp = new Uint32Array(0)
  ticksPerSecond: number

  constructor(ticksPerSecond = 12) {
    if (!(ticksPerSecond > 0) || !Number.isFinite(ticksPerSecond)) throw new RangeError('Invalid tick rate')
    this.ticksPerSecond = ticksPerSecond
  }

  step(w: World) {
    w.ticks++
    if (this.waterStamp.length !== w.volume || w.ticks === 1) this.waterStamp = new Uint32Array(w.volume)
    if (w.counts[Mat.Water]) this.water(w)
    const samples = Math.ceil(w.volume / 28)
    for (let k = 0; k < samples; k++) {
      const i = Math.floor(w.random() * w.volume)
      materials[w.materialId[i]].onRandomTick?.(w, i % w.sx, Math.floor(i / w.layer), Math.floor(i / w.sx) % w.sz)
    }
    // Newborns start next tick. A kill takes effect immediately, even if the
    // victim's turn is later in this pass. Compact in place after all actions.
    const adults = w.agents.length
    for (let i = 0; i < adults; i++) w.agents[i].step(w)
    let live = 0
    for (const agent of w.agents) if (agent.alive) w.agents[live++] = agent
    w.agents.length = live
    w.atmosphere.advance(w)
  }

  private water(w: World) {
    // Bottom-up traversal and stamps allow each parcel one movement per tick.
    const stamp = w.ticks >>> 0
    for (let i = 0; i < w.volume; i++) {
      if (w.materialId[i] !== Mat.Water || this.waterStamp[i] === stamp) continue
      const soil = w.nearby(i, Mat.Soil)
      if (soil >= 0) {
        const absorbed = Math.min(w.moisture[i], 255 - w.moisture[soil], 9)
        const solute = Math.min(255 - w.nutrients[soil], Math.round(w.nutrients[i] * absorbed / w.moisture[i]))
        w.nutrients[soil] += solute
        w.nutrients[i] -= solute
        w.moisture[soil] += absorbed
        w.moisture[i] -= absorbed
        if (absorbed) w.revision++
        if (!w.moisture[i]) { w.dryWaterCell(i); continue }
      }
      const below = w.neighbor(i, 2)
      if (below >= 0 && (w.materialId[below] === Mat.Air ||
          (w.materialId[below] === Mat.Water && w.moisture[below] < 255))) {
        this.pour(w, i, below, w.moisture[i])
        continue
      }
      const first = Math.floor(w.random() * 4)
      for (let n = 0; n < 4; n++) {
        const dir = (first + n) % 4
        const j = w.neighbor(i, dir < 2 ? dir : dir + 2)
        if (j < 0 || (w.materialId[j] !== Mat.Air && w.materialId[j] !== Mat.Water)) continue
        const diff = w.moisture[i] - w.moisture[j]
        // Surface tension leaves small beads stable on level ground.
        if (diff < 32) continue
        this.pour(w, i, j, Math.floor(diff / 2))
        break
      }
    }
  }

  private pour(w: World, from: number, to: number, available: number) {
    const amount = Math.min(available, 255 - w.moisture[to])
    const solute = Math.min(255 - w.nutrients[to], Math.round(w.nutrients[from] * amount / w.moisture[from]))
    w.write(to, Mat.Water, w.moisture[to] + amount, w.nutrients[to] + solute)
    this.waterStamp[to] = w.ticks >>> 0
    const left = w.moisture[from] - amount
    w.nutrients[from] -= solute
    if (left) w.write(from, Mat.Water, left, w.nutrients[from])
    else w.dryWaterCell(from)
  }
}
