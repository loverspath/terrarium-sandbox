import type { World } from '../core/world'
import { Mat } from './registry'

export function mix(w: World, field: Uint8Array, a: number, b: number, divisor: number) {
  const amount = Math.trunc((field[a] - field[b]) / divisor)
  if (!amount) return
  field[a] -= amount
  field[b] += amount
  w.revision++
}

export function soilTick(w: World, x: number, y: number, z: number) {
  const i = w.index(x, y, z)
  const j = w.neighbor(i, Math.floor(w.random() * 6))
  if (j >= 0 && w.materialId[j] === Mat.Soil) {
    mix(w, w.moisture, i, j, 5)
    mix(w, w.nutrients, i, j, 9)
  }
}

function vascular(id: Mat) { return id === Mat.Stem || id === Mat.Leaf || id === Mat.Root || id === Mat.Moss }

function transport(w: World, i: number) {
  const start = Math.floor(w.random() * 6)
  for (let k = 0; k < 6; k++) {
    const j = w.neighbor(i, (start + k) % 6)
    if (j < 0 || (!vascular(w.materialId[j]) && w.materialId[j] !== Mat.Soil)) continue
    mix(w, w.moisture, i, j, 4)
    mix(w, w.nutrients, i, j, 6)
    break
  }
}

export function rootTick(w: World, x: number, y: number, z: number) {
  transport(w, w.index(x, y, z))
}

function buddingSite(w: World, i: number, id: Mat) {
  if (id === Mat.Moss) {
    const dir = Math.floor(w.random() * 4)
    const side = dir < 2 ? dir : dir + 2
    const j = w.neighbor(i, side)
    return j >= w.layer && w.materialId[j] === Mat.Air && w.materialId[j - w.layer] === Mat.Soil ? j : -1
  }
  const face = w.random() < 0.5 ? 3 : Math.floor(w.random() * 6)
  const j = w.neighbor(i, face)
  return j >= 0 && w.materialId[j] === Mat.Air ? j : -1
}

export function plantTick(w: World, x: number, y: number, z: number) {
  const i = w.index(x, y, z)
  const id = w.materialId[i]
  transport(w, i)
  const age = w.meta[i]
  if (age >= 250 || (w.moisture[i] < 4 && w.random() < 0.075)) {
    w.write(i, Mat.OrganicMatter, w.moisture[i], w.nutrients[i])
    return
  }
  if (w.random() < 0.05) w.meta[i]++
  if (w.atmosphere.light < 0.06 && w.random() < 0.3) w.atmosphere.exchange(w, false)
  if (w.moisture[i] < 16 || w.nutrients[i] < 4 || w.atmosphere.co2 < 0.00008 ||
      w.random() > w.atmosphere.light || !w.illuminated(i)) return
  w.atmosphere.exchange(w, true)
  if (w.random() < 0.15) w.atmosphere.evaporate(w, i, 1)
  if (w.random() > 0.035) return
  if (id === Mat.Stem && y && w.materialId[i - w.layer] === Mat.Soil && w.random() < 0.2) {
    const root = i - w.layer
    w.write(root, Mat.Root, w.moisture[root], w.nutrients[root])
    return
  }
  const j = buddingSite(w, i, id)
  if (j < 0) return
  const next = id === Mat.Moss ? Mat.Moss : id === Mat.Stem && w.random() < 0.35 ? Mat.Stem : Mat.Leaf
  w.moisture[i] -= 8
  w.nutrients[i] -= 3
  w.write(j, next, 8, 3)
}

export function fungusTick(w: World, x: number, y: number, z: number) {
  const i = w.index(x, y, z)
  const soil = w.nearby(i, Mat.Soil)
  if (soil >= 0) mix(w, w.moisture, i, soil, 5)
  if (w.atmosphere.humidity < 0.55 && w.moisture[i] < 10) {
    if (w.random() < 0.05) w.write(i, Mat.OrganicMatter, w.moisture[i], w.nutrients[i])
    return
  }
  const shaded = !w.illuminated(i) || w.atmosphere.light < 0.4
  if (!shaded && w.random() > 0.08) return
  const food = w.nearby(i, Mat.OrganicMatter)
  if (food >= 0 && soil >= 0 && w.random() < 0.35) {
    const returned = Math.min(255 - w.nutrients[soil], 28 + w.nutrients[food])
    w.nutrients[soil] += returned
    const stored = w.nutrients[i] + 12
    const wet = w.moisture[food]
    w.write(food, Mat.Mycelium, wet, Math.max(0, w.nutrients[food] - returned))
    w.nutrients[i] = Math.min(255, stored)
    w.atmosphere.exchange(w, false)
  }
  if (w.materialId[i] === Mat.Mycelium && w.atmosphere.humidity >= 0.65 &&
      w.moisture[i] >= 12 && w.nutrients[i] >= 6 && w.random() < 0.08) {
    const up = w.neighbor(i, 3)
    if (up >= 0 && w.materialId[up] === Mat.Air) {
      w.moisture[i] -= 8
      w.nutrients[i] -= 5
      w.write(up, Mat.Mushroom, 8, 5)
    }
  }
  if (w.materialId[i] === Mat.Mushroom && w.random() < 0.04 && ++w.meta[i] >= 190) {
    w.write(i, Mat.OrganicMatter, w.moisture[i], w.nutrients[i])
  }
}
