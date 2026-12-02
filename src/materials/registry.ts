import type { World } from '../core/world'
import { soilTick, plantTick, fungusTick, rootTick, litterTick } from './ecology'

export enum Mat { Air, Stone, Gravel, Soil, Water, Stem, Leaf, Moss, Mycelium, Mushroom, OrganicMatter, Root }
export interface MaterialDef {
  id: Mat
  name: string
  color: number
  opacity: number
  solid: boolean
  onRandomTick?: (world: World, x: number, y: number, z: number) => void
}

export const materials: MaterialDef[] = []
export function register(def: MaterialDef) {
  if (!Number.isInteger(def.id) || def.id < 0 || def.id > 255 || materials[def.id]) {
    throw new Error('Material IDs must be unique bytes')
  }
  materials[def.id] = def
}

function add(id: Mat, name: string, color: number, onRandomTick?: MaterialDef['onRandomTick'], opacity = 1, solid = true) {
  register({ id, name, color, opacity, solid, onRandomTick })
}
add(Mat.Air, 'Air', 0xdce9dd, undefined, 0, false)
add(Mat.Stone, 'Stone', 0x8e9380)
add(Mat.Gravel, 'Drainage gravel', 0x9a9483)
add(Mat.Soil, 'Loam', 0x98724d, soilTick)
add(Mat.Water, 'Water', 0x54b8af, undefined, 0.68, false)
add(Mat.Stem, 'Fern stem', 0x54743b, plantTick)
add(Mat.Leaf, 'Fern frond', 0x648e42, plantTick)
add(Mat.Moss, 'Moss', 0x80a741, plantTick)
add(Mat.Mycelium, 'Mycelium', 0xd4be95, fungusTick)
add(Mat.Mushroom, 'Mushroom', 0x87d7c8, fungusTick)
add(Mat.OrganicMatter, 'Organic matter', 0x724b32, litterTick)
add(Mat.Root, 'Root', 0xaa8050, rootTick)
