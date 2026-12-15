/**
 * Sync capability probe. When WebGPU is missing, the site falls back to the
 * Three.js NeuralGraph in the Hero and the SVG ScrollWave for the river.
 */
export const hasWebGPU = typeof navigator !== "undefined" && "gpu" in navigator
