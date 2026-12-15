/**
 * Every tunable for the node-network → river system lives here.
 * Values marked “shader” also exist as consts in src/vgpu/scene.wgsl —
 * change them in both places (they are kept in sync manually).
 */
export const CONFIG = {
  // --- palette ---
  ink: "#3A3F47", // dark slate edges / river stroke
  slate: "#525866", // secondary slate
  lime: "#D9F94C", // warm lime accent (hub halo, tip, indicators)
  nodeColor: "#002DA5", // node dots

  // --- hero mesh (lean) ---
  nodeCount: 15, // MUST match NODE_COUNT in scene.wgsl (1 hub + 4 inner + 10 outer)
  edgeCount: 25, // MUST match EDGE_COUNT in scene.wgsl (nearest-neighbour links per node)
  meshRadius: 2.2, // scene units (outer ring radius)
  meshCenterX: 0.77, // fraction across the hero's right column
  meshCenterY: 0.5,
  meshScale: 0.16, // px per scene unit, × hero height
  meshClearance: 24, // px kept clear of the hero text / right-column edge
  focal: 6.0, // perspective focal length (scene units)

  // --- mouse spin ---
  spinSensitivity: 0.006, // rad per px of drag
  spinDamping: 0.94, // inertia decay per frame on release
  idleSpin: 0.0016, // gentle auto-rotation rad/frame when untouched

  // --- scroll unravel ---
  unravelRange: 1.1, // × hero height: scroll distance over which 0→1 runs

  // --- river ---
  riverTop: 110, // px from viewport top (clears the floating navbar pill)
  riverBottomMargin: 80, // px from viewport bottom
  channelGap: 0.5, // fraction of the margin between content and dot rail
  ampMax: 42, // wave amplitude cap, px
  wavelength: 340, // px
  flowSpeed: 0.016, // river drift loops per second — MUST match scene.wgsl
  curveSway: 0.2, // curve phase sway rad/s — MUST match scene.wgsl
} as const

export function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16)
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}
