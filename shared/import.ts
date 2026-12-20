// Import point for room scans (LiDAR / RoomPlan / photogrammetry). Out of scope for the MVP.
//
// A future importer only needs to turn a scan into these actions; everything downstream
// (undo, autosave, pricing, the customer view) already works from scene actions.
//
// Suggested shape, e.g. for Apple RoomPlan's CapturedRoom JSON:
//   walls    -> set_room_polygon (floor outline from wall start/end points, wallHeight = max wall height)
//   doors    -> add_opening { type: 'door', wallIndex, offset, width, height }
//   windows  -> add_opening { type: 'window', ..., sillHeight }
//   objects  -> add_element (cabinet/storage categories map to base_cabinet / tall_unit, etc.)
import type { SceneAction } from './sceneOps';

export interface RoomScan {
  source: 'roomplan' | 'other';
  /** Raw vendor payload; parsing is not implemented yet. */
  payload: unknown;
}

export function scanToActions(_scan: RoomScan): SceneAction[] {
  throw new Error('Room scan import is not implemented yet');
}
