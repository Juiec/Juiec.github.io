import { useEffect, useRef } from "react"
import { useVgpuScene } from "../vgpu/useVgpuScene"
import ScrollWave from "./ScrollWave"

/**
 * Fixed full-viewport canvas for the node-network → river system.
 * Pointer events pass through (drag is handled on window, restricted to the
 * Hero's right half, and never on links/buttons). If WebGPU init fails,
 * falls back to the SVG ScrollWave.
 */
export default function VgpuScene({ onFail }: { onFail?: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const failed = useVgpuScene(canvasRef)

  useEffect(() => {
    if (failed) onFail?.()
  }, [failed, onFail])

  if (failed) return <ScrollWave />

  return (
    <canvas
      ref={canvasRef}
      aria-hidden
      style={{
        position: "fixed",
        inset: 0,
        width: "100%",
        height: "100%",
        pointerEvents: "none",
        zIndex: 0,
      }}
    />
  )
}
