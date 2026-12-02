import type { World } from '../core/world'
import { Mat, materials } from './registry'

export function mix(w: World, field: Uint8Array, a: number, b: number, divisor: number) {
  const amount = Math.trunc((field[a] - field[b]) / divisor)
  if (!amount) return
  field[a] -= amount
  field[b] += amount
  w.revision++
}

function addStress(w: World, i: number, amount: number) {
  const prev = w.meta[i]
  const next = Math.min(250, Math.max(0, prev + amount))
  if (next !== prev) {
    w.meta[i] = next
    if ((prev >> 4) !== (next >> 4)) w.revision++
  }
}

// Dappled canopy light reaches through tree fronds; solid rock/soil above blocks light.
function canopyLit(w: World, i: number): boolean {
  for (let p = i + w.layer; p < w.volume; p += w.layer) {
    const m = w.materialId[p]
    if (m === Mat.Leaf || m === Mat.Stem || m === Mat.Moss) continue
    if (materials[m].opacity >= 1) return false
  }
  return true
}

function countAdjacentMat(w: World, i: number, id: Mat): number {
  let count = 0
  for (let f = 0; f < 6; f++) {
    const j = w.neighbor(i, f)
    if (j >= 0 && w.materialId[j] === id) count++
  }
  return count
}

function hasNearbyMat(w: World, x: number, y: number, z: number, radius: number, id: Mat): boolean {
  for (let dz = -radius; dz <= radius; dz++) {
    const nz = z + dz
    if (nz < 0 || nz >= w.sz) continue
    for (let dx = -radius; dx <= radius; dx++) {
      const nx = x + dx
      if (nx < 0 || nx >= w.sx) continue
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy
        if (ny < 0 || ny >= w.sy) continue
        if (w.get(nx, ny, nz) === id) return true
      }
    }
  }
  return false
}

export function soilTick(w: World, x: number, y: number, z: number) {
  const i = w.index(x, y, z)
  const j = w.neighbor(i, Math.floor(w.random() * 6))
  if (j >= 0 && w.materialId[j] === Mat.Soil) {
    mix(w, w.moisture, i, j, 5)
    mix(w, w.nutrients, i, j, 9)
  }
  if (w.lid === 'open' && w.atmosphere.humidity < 0.56 && w.moisture[i] > 0 && w.random() < 0.45) {
    w.moisture[i] = Math.max(0, w.moisture[i] - 4)
  }
  if (w.moisture[i] >= 20 && w.nutrients[i] >= 10 && w.random() < 0.015) {
    w.atmosphere.exchange(w, false, 0.25)
  }
  // Dormant seed & spore bank: fertile, damp soil can slowly sprout moss or mycelium.
  const up = w.neighbor(i, 3)
  if (up >= 0 && w.materialId[up] === Mat.Air && w.moisture[i] >= 48 && w.nutrients[i] >= 48) {
    const shaded = !w.illuminated(up) || w.atmosphere.light < 0.45
    if (!shaded && w.atmosphere.light >= 0.4 && w.atmosphere.humidity >= 0.56 && w.random() < 0.0005) {
      w.write(up, Mat.Moss, 18, 12, 0)
    } else if (shaded && w.atmosphere.humidity >= 0.66 && w.moisture[i] >= 65 &&
               w.counts[Mat.Mycelium] < 90 && w.random() < 0.0007) {
      w.write(up, Mat.Mycelium, 18, 12, 0)
    }
  }
}

function vascular(id: Mat) { return id === Mat.Stem || id === Mat.Leaf || id === Mat.Root || id === Mat.Moss }

function transport(w: World, i: number) {
  const start = Math.floor(w.random() * 6)
  for (let k = 0; k < 6; k++) {
    const j = w.neighbor(i, (start + k) % 6)
    if (j < 0 || (!vascular(w.materialId[j]) && w.materialId[j] !== Mat.Soil)) continue
    mix(w, w.moisture, i, j, 3)
    mix(w, w.nutrients, i, j, 3)
    break
  }
  // Roots & stems actively pump water and soil nutrients upward into foliage.
  const id = w.materialId[i]
  if (id === Mat.Root || id === Mat.Stem) {
    const up = w.neighbor(i, 3)
    if (up >= 0 && vascular(w.materialId[up])) {
      if (w.moisture[i] > w.moisture[up] + 2) mix(w, w.moisture, i, up, 2)
      if (w.nutrients[i] > w.nutrients[up] + 1) mix(w, w.nutrients, i, up, 2)
    }
  }
}

export function rootTick(w: World, x: number, y: number, z: number) {
  const i = w.index(x, y, z)
  transport(w, i)
  const up = w.neighbor(i, 3)
  if (up >= 0 && vascular(w.materialId[up])) {
    if (w.moisture[i] > w.moisture[up] + 4) mix(w, w.moisture, i, up, 3)
    if (w.nutrients[i] > w.nutrients[up] + 2) mix(w, w.nutrients, i, up, 4)
  }
}

function buddingSite(w: World, i: number, id: Mat) {
  if (id === Mat.Moss) {
    const dir = Math.floor(w.random() * 4)
    const side = dir < 2 ? dir : dir + 2
    const j = w.neighbor(i, side)
    if (j < w.layer || w.materialId[j] !== Mat.Air) return -1
    const base = w.materialId[j - w.layer]
    return base === Mat.Soil || base === Mat.Stone || base === Mat.OrganicMatter ? j : -1
  }
  const face = w.random() < 0.5 ? 3 : Math.floor(w.random() * 6)
  const j = w.neighbor(i, face)
  return j >= 0 && w.materialId[j] === Mat.Air ? j : -1
}

export function plantTick(w: World, x: number, y: number, z: number) {
  const i = w.index(x, y, z)
  const id = w.materialId[i]
  transport(w, i)

  if (w.lid === 'open' && w.atmosphere.humidity < 0.56 && w.moisture[i] > 0 && w.random() < 0.36) {
    w.moisture[i] = Math.max(0, w.moisture[i] - 2)
  }

  const lit = id === Mat.Stem ? true : id === Mat.Moss ? w.illuminated(i) : canopyLit(w, i)
  const globalDark = w.atmosphere.light < 0.08
  const occluded = id === Mat.Leaf && !lit
  const dry = w.moisture[i] < 12 || (w.atmosphere.humidity < 0.42 && w.moisture[i] < 24)
  const starved = w.nutrients[i] < 2

  if (globalDark) {
    // Only sustained darkness (lightMode='dark') drives rapid etiolation; normal night is mild.
    const darkAmt = w.lightMode === 'dark' ? 8 : 1
    addStress(w, i, darkAmt)
    if (w.random() < 0.55) w.atmosphere.exchange(w, false, 0.55)
  } else if (occluded) {
    addStress(w, i, 4)
  }
  if (dry) addStress(w, i, w.moisture[i] < 5 ? 16 : 9)
  if (starved && !globalDark) addStress(w, i, 5)

  if (w.meta[i] >= 220 || (w.moisture[i] < 3 && w.random() < 0.25)) {
    w.write(i, Mat.OrganicMatter, w.moisture[i], Math.max(8, w.nutrients[i]))
    return
  }

  if (globalDark || w.moisture[i] < 12 || starved || w.atmosphere.co2 < 0.00008) return
  if (id === Mat.Leaf && !lit) return
  // Moss still photosynthesizes softly in dappled shade.
  if (id === Mat.Moss && !lit && w.random() > 0.65) return
  if (w.random() > Math.max(0.18, w.atmosphere.light)) return

  // Active photosynthesis & transpiration
  w.atmosphere.exchange(w, true)
  if (w.random() < 0.14) w.atmosphere.evaporate(w, i, 1)

  // Healthy illuminated flora sheds mild stress quickly; heavily stripped flora recovers slowly.
  if (w.meta[i] > 0 && w.moisture[i] >= 16 && w.nutrients[i] >= 6) {
    if (w.meta[i] < 55 && w.random() < 0.44) addStress(w, i, -6)
    else if (w.meta[i] >= 55 && w.random() < 0.12) addStress(w, i, -2)
  }
  // Soil-anchored roots/moss slowly consume nutrients; canopy fronds inherit nutrients via sap flow.
  if ((id === Mat.Moss || (id === Mat.Stem && y > 0 && w.materialId[i - w.layer] === Mat.Soil)) &&
      w.random() < 0.02 && w.nutrients[i] > 2) {
    w.nutrients[i]--
  }

  if (w.random() > 0.068) return
  if (w.meta[i] >= 55 || w.moisture[i] < 16 || w.nutrients[i] < 6) return

  if (id === Mat.Stem && y && w.materialId[i - w.layer] === Mat.Soil && w.random() < 0.22) {
    const root = i - w.layer
    w.write(root, Mat.Root, w.moisture[root], w.nutrients[root])
    return
  }

  const j = buddingSite(w, i, id)
  if (j < 0) return
  const next = id === Mat.Moss ? Mat.Moss : id === Mat.Stem && w.random() < 0.35 ? Mat.Stem : Mat.Leaf
  w.moisture[i] = Math.max(0, w.moisture[i] - 8)
  w.nutrients[i] = Math.max(0, w.nutrients[i] - 5)
  w.write(j, next, 12, 8, 0)
}

export function litterTick(w: World, x: number, y: number, z: number) {
  const i = w.index(x, y, z)
  const soil = w.nearby(i, Mat.Soil)
  if (soil >= 0) mix(w, w.moisture, i, soil, 5)
  const shaded = !w.illuminated(i) || w.atmosphere.light < 0.45
  const hum = w.atmosphere.humidity
  const moldLimit = hum > 0.85 ? 900 : Math.max(18, Math.floor(w.volume * 0.0018))

  // Damp shaded leaf litter naturally inoculates sparse forest-floor mycelium.
  if (shaded && hum >= 0.65 && w.moisture[i] >= 24 && w.counts[Mat.Mycelium] < moldLimit) {
    if (w.random() < (hum > 0.85 ? 0.045 : 0.0025)) {
      w.write(i, Mat.Mycelium, Math.max(20, w.moisture[i]), Math.min(255, Math.max(12, w.organicNutrients(i))))
      w.atmosphere.exchange(w, false, 0.35)
      return
    }
  }
  if (w.moisture[i] >= 10 && w.random() < 0.26) {
    w.atmosphere.exchange(w, false, w.atmosphere.light < 0.2 ? 1.4 : 0.65)
  }
  if (soil >= 0 && w.moisture[i] >= 14 && w.random() < 0.05) {
    const avail = w.organicNutrients(i)
    if (avail > 0 && w.nutrients[soil] < 255) {
      const give = Math.min(4, 255 - w.nutrients[soil], avail)
      w.nutrients[soil] += give
      const left = avail - give
      w.write(i, left > 0 ? Mat.OrganicMatter : Mat.Air, left > 0 ? w.moisture[i] : 0, left)
    }
  }
}

export function fungusTick(w: World, x: number, y: number, z: number) {
  const i = w.index(x, y, z)
  const soil = w.nearby(i, Mat.Soil)
  if (soil >= 0) mix(w, w.moisture, i, soil, 5)

  const hum = w.atmosphere.humidity
  const outbreak = hum > 0.85

  // Dry dieback (ventilating via open lid suppresses mycelium & mold outbreaks).
  if (hum < 0.54 && w.moisture[i] < 18) {
    if (w.random() < (hum < 0.44 ? 0.26 : 0.09)) {
      w.write(i, Mat.OrganicMatter, w.moisture[i], Math.max(6, w.nutrients[i]))
    }
    return
  }

  const shaded = !w.illuminated(i) || w.atmosphere.light < 0.45
  if (!outbreak && !shaded && w.random() > 0.14) return

  // Decompose adjacent OrganicMatter into soil nutrients + spread mycelium (bounded unless outbreak).
  const food = w.nearby(i, Mat.OrganicMatter)
  const normalMyceliumCap = Math.max(20, Math.floor(w.counts[Mat.Soil] * 0.015))
  if (food >= 0 && w.random() < (outbreak ? 0.42 : 0.18)) {
    const available = w.organicNutrients(food)
    const targetSoil = soil >= 0 ? soil : w.nearby(food, Mat.Soil)
    const returned = targetSoil >= 0 ? Math.min(255 - w.nutrients[targetSoil], Math.floor(available * 0.8)) : 0
    if (targetSoil >= 0) w.nutrients[targetSoil] += returned
    const wet = w.moisture[food]
    const left = available - returned
    const becomeMyc = (outbreak || w.counts[Mat.Mycelium] < normalMyceliumCap) && left <= 255
    w.write(food, becomeMyc ? Mat.Mycelium : (left > 0 ? Mat.OrganicMatter : Mat.Air),
      Math.max(14, wet), Math.max(becomeMyc ? 8 : 0, left))
    w.atmosphere.exchange(w, false, outbreak ? 1.5 : 0.25)
  }

  // Over-humid Mold Outbreak: mycelium invades damp foliage/moss and drains heavy O2.
  if (outbreak && w.materialId[i] === Mat.Mycelium) {
    w.atmosphere.exchange(w, false, 1.8)
    for (let f = 0; f < 6; f++) {
      const j = w.neighbor(i, f)
      if (j < 0) continue
      const m = w.materialId[j]
      if ((m === Mat.Moss || m === Mat.Leaf || m === Mat.Stem) && w.random() < 0.26) {
        addStress(w, j, 24)
        if (w.meta[j] >= 90 || w.random() < 0.22) {
          w.write(j, Mat.Mycelium, Math.max(24, w.moisture[j]), Math.max(12, w.nutrients[j] + 4))
        }
      } else if (m === Mat.Soil && w.moisture[j] >= 30 && w.random() < 0.12) {
        const up = w.neighbor(j, 3)
        if (up >= 0 && w.materialId[up] === Mat.Air) {
          w.write(up, Mat.Mycelium, 24, 10)
        }
      }
    }
  } else if (w.materialId[i] === Mat.Mycelium && shaded && hum >= 0.60 && w.moisture[i] >= 14 &&
             w.counts[Mat.Mycelium] < normalMyceliumCap && countAdjacentMat(w, i, Mat.Mycelium) <= 1 && w.random() < 0.04) {
    const dir = Math.floor(w.random() * 4)
    const side = dir < 2 ? dir : dir + 2
    const j = w.neighbor(i, side)
    if (j >= w.layer && w.materialId[j] === Mat.Air && w.materialId[j - w.layer] === Mat.Soil &&
        w.moisture[j - w.layer] >= 28 && w.nutrients[j - w.layer] >= 18) {
      w.write(j, Mat.Mycelium, 16, 8)
    }
  }

  // Fruiting: Mycelium produces Mushrooms (meta: 1 = stem, 2 = cap) with spacing guard.
  const mushCap = Math.max(18, Math.min(260, Math.floor(w.counts[Mat.Mycelium] * 2.1)))
  if (w.materialId[i] === Mat.Mycelium && hum >= 0.60 && w.moisture[i] >= 10 && w.nutrients[i] >= 5 &&
      w.counts[Mat.Mushroom] < mushCap && w.random() < 0.14) {
    const up = w.neighbor(i, 3)
    if (up >= 0 && w.materialId[up] === Mat.Air && !hasNearbyMat(w, x, y + 1, z, 1, Mat.Mushroom)) {
      w.moisture[i] -= 6
      w.nutrients[i] -= 4
      // meta = 1 signals a young stem capable of sprouting a small 2-3 voxel cluster.
      w.write(up, Mat.Mushroom, 14, 6, 1)
    }
  }

  // Mushroom colony growth (2-3 voxel clusters: 1 stem + 1-2 caps), spore dispersal, and senescence.
  if (w.materialId[i] === Mat.Mushroom) {
    w.atmosphere.exchange(w, false, 0.15)
    // Only stems (meta === 1 or 2, < 10) can grow up to 2 cap/cluster neighbors.
    if (w.meta[i] >= 1 && w.meta[i] <= 3 && hum >= 0.60 && w.moisture[i] >= 6 && w.random() < 0.35) {
      const up = w.neighbor(i, 3)
      const capSpot = up >= 0 && w.materialId[up] === Mat.Air ? up
        : w.neighbor(i, [0, 1, 4, 5][Math.floor(w.random() * 4)])
      if (capSpot >= 0 && w.materialId[capSpot] === Mat.Air && countAdjacentMat(w, i, Mat.Mushroom) <= 2) {
        // Cap voxels get meta=10 so caps do NOT chain infinitely!
        w.write(capSpot, Mat.Mushroom, Math.max(8, w.moisture[i] - 2), Math.max(4, w.nutrients[i] - 1), 10)
        w.meta[i]++
      }
    }
    // Mature mushroom releases spores onto shaded damp Soil/OrganicMatter within 2-3 cells.
    if (w.meta[i] >= 10 && w.meta[i] < 130 && hum >= 0.62 && w.counts[Mat.Mycelium] < normalMyceliumCap && w.random() < 0.06) {
      const dx = Math.floor(w.random() * 7) - 3
      const dz = Math.floor(w.random() * 7) - 3
      const sx = x + dx, sz = z + dz
      if (sx >= 0 && sx < w.sx && sz >= 0 && sz < w.sz) {
        for (let sy = Math.min(w.sy - 2, y + 2); sy >= 1; sy--) {
          const floor = w.index(sx, sy - 1, sz)
          const cell = w.index(sx, sy, sz)
          const fm = w.materialId[floor]
          if (w.materialId[cell] === Mat.Air && (fm === Mat.Soil || fm === Mat.OrganicMatter) &&
              w.moisture[floor] >= 24 && !hasNearbyMat(w, sx, sy, sz, 1, Mat.Mycelium)) {
            w.write(cell, Mat.Mycelium, 16, 8)
            break
          }
        }
      }
    }
    if (w.random() < 0.14) {
      if (w.meta[i] < 10) w.meta[i] = 10
      w.meta[i]++
      if (w.meta[i] >= 170) {
        w.write(i, Mat.OrganicMatter, w.moisture[i], Math.max(6, w.nutrients[i]))
      }
    }
  }
}
