import { useEffect, useRef, useState } from "react"
import { effect, frameLoop, init, surface } from "vgpu"
import type { Effect, Gpu, Surface } from "vgpu"
import { prepareShader } from "@vgpu/wgsl/prepare"
import sceneWgsl from "./scene.wgsl?raw"
import { CONFIG, hexToRgb } from "./config"

/**
 * Owns the whole node-network → river scene: WebGPU init, canvas surface,
 * the single fullscreen effect with shared uniforms, mouse-spin state with
 * inertia/damping/idle rotation, scroll-linked unravel + river progress,
 * resize syncing (autoResize: false + ResizeObserver), and cleanup.
 */
export function useVgpuScene(canvasRef: React.RefObject<HTMLCanvasElement | null>) {
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    let disposed = false
    let gpu: Gpu | null = null
    let surf: Surface | null = null
    let fx: Effect | null = null
    const cleanups: (() => void)[] = []

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches

    const spin = { x: -0.15, y: 0.4, vx: 0, vy: 0, dragging: false }
    let lastPointer: { x: number; y: number } | null = null

    const scene = {
      viewport: [1, 1] as [number, number],
      center: [0, 0] as [number, number],
      channelX: 0,
      amp: 30,
      wavelength: CONFIG.wavelength,
      riverTop: CONFIG.riverTop,
      riverBottom: 600,
      tipY: 200,
      scale: 100,
      focal: CONFIG.focal,
      time: 0,
      unravel: 0,
      pageProgress: 0,
      spinX: spin.x,
      spinY: spin.y,
      motion: reduced ? 0 : 1,
      ink: hexToRgb(CONFIG.ink),
      slate: hexToRgb(CONFIG.slate),
      lime: hexToRgb(CONFIG.lime),
      nodeColor: hexToRgb(CONFIG.nodeColor),
    }

    const writeUniforms = (overrides?: Partial<typeof scene>) => {
      if (overrides) Object.assign(scene, overrides)
      fx?.set({ scene })
    }

    // Layout geometry, recomputed each frame from live element rects.
    const geometry = () => {
      const vw = window.innerWidth
      const vh = window.innerHeight
      const hero = document.getElementById("hero")
      const rect = hero?.getBoundingClientRect()
      const heroW = rect?.width ?? vw * 0.5
      const heroH = rect?.height ?? vh
      const heroLeft = rect?.left ?? 0
      const heroTop = rect?.top ?? 0

      // Layout clearance: the cluster must stay inside the hero's right
      // column and never crowd the text column (grid splits at 55%/50%).
      const rightColLeft = heroLeft + heroW * 0.55
      const heroRight = rect?.right ?? vw
      const center: [number, number] = [
        heroLeft + heroW * CONFIG.meshCenterX,
        heroTop + heroH * CONFIG.meshCenterY,
      ]
      const availHalf = Math.min(
        center[0] - (rightColLeft + CONFIG.meshClearance),
        heroRight - CONFIG.meshClearance - center[0],
        heroH * 0.34,
      )
      // 1.35 covers the perspective magnification of the nearest nodes.
      const scale = Math.min(heroH * CONFIG.meshScale, availHalf / (CONFIG.meshRadius * 1.35))

      // River channel: between the content container and the dot rail when
      // there is margin; otherwise tucked inside the container's right gutter.
      const containerW = Math.min(1200, vw - 32)
      const containerRight = (vw + containerW) / 2
      const railLeft = vw - 48
      const margin = railLeft - containerRight
      let channelX: number
      let amp: number
      if (margin >= 56) {
        channelX = containerRight + margin * CONFIG.channelGap
        amp = Math.min(CONFIG.ampMax, margin * 0.4)
      } else {
        channelX = containerRight - 28
        amp = Math.min(CONFIG.ampMax * 0.6, 26)
      }

      const riverBottom = vh - CONFIG.riverBottomMargin
      const docH = document.documentElement.scrollHeight
      const pageProgress = Math.min(1, Math.max(0, window.scrollY / Math.max(1, docH - vh)))
      const unravel = Math.min(1, Math.max(0, window.scrollY / Math.max(1, heroH * CONFIG.unravelRange)))
      const tipY = CONFIG.riverTop + 60 + (riverBottom - CONFIG.riverTop - 100) * pageProgress

      return { vw, vh, scale, center, channelX, amp, riverBottom, pageProgress, unravel, tipY }
    }

    const syncFromScroll = () => {
      const g = geometry()
      writeUniforms({
        viewport: [g.vw, g.vh],
        center: g.center,
        scale: g.scale,
        channelX: g.channelX,
        amp: g.amp,
        riverBottom: g.riverBottom,
        pageProgress: g.pageProgress,
        unravel: g.unravel,
        tipY: g.tipY,
        spinX: spin.x,
        spinY: spin.y,
      })
    }

    // --- mouse spin: drag to rotate, inertia + damping on release, idle drift ---
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null
      if (!target || target.closest("a, button")) return
      const hero = document.getElementById("hero")
      if (!hero || !hero.contains(target)) return
      const rect = hero.getBoundingClientRect()
      if (e.clientX < rect.left + rect.width * 0.5) return
      spin.dragging = true
      spin.vx = 0
      spin.vy = 0
      lastPointer = { x: e.clientX, y: e.clientY }
    }
    const onPointerMove = (e: PointerEvent) => {
      if (!spin.dragging || !lastPointer) return
      const dx = e.clientX - lastPointer.x
      const dy = e.clientY - lastPointer.y
      lastPointer = { x: e.clientX, y: e.clientY }
      spin.y += dx * CONFIG.spinSensitivity
      spin.x += dy * CONFIG.spinSensitivity
      spin.vy = dx * CONFIG.spinSensitivity
      spin.vx = dy * CONFIG.spinSensitivity
    }
    const onPointerUp = () => {
      spin.dragging = false
      lastPointer = null
    }
    window.addEventListener("pointerdown", onPointerDown)
    window.addEventListener("pointermove", onPointerMove)
    window.addEventListener("pointerup", onPointerUp)
    window.addEventListener("pointercancel", onPointerUp)
    cleanups.push(() => {
      window.removeEventListener("pointerdown", onPointerDown)
      window.removeEventListener("pointermove", onPointerMove)
      window.removeEventListener("pointerup", onPointerUp)
      window.removeEventListener("pointercancel", onPointerUp)
    })

    const stepSpin = () => {
      if (spin.dragging) return
      spin.x += spin.vx
      spin.y += spin.vy
      spin.vx *= CONFIG.spinDamping
      spin.vy *= CONFIG.spinDamping
      if (Math.abs(spin.vx) < 1e-4 && Math.abs(spin.vy) < 1e-4) {
        spin.y += CONFIG.idleSpin
      }
    }

    const drawStatic = () => {
      if (!surf || !fx || disposed) return
      const g = geometry()
      writeUniforms({
        viewport: [g.vw, g.vh],
        center: g.center,
        scale: g.scale,
        channelX: g.channelX,
        amp: g.amp,
        riverBottom: g.riverBottom,
        unravel: 1,
        pageProgress: 0.5,
        tipY: (g.riverTop + g.riverBottom) / 2,
        time: 0,
        motion: 0,
        spinX: -0.15,
        spinY: 0.4,
      })
      // one-shot draw outside the frame loop
      fx.draw(surf)
    }

    const boot = async () => {
      try {
        gpu = await init()
      } catch (err) {
        console.error("[vgpu] init failed — falling back to Three.js/SVG. Reason:", err)
        if (!disposed) setFailed(true)
        return
      }
      if (disposed || !gpu) {
        gpu?.dispose()
        return
      }

      surf = surface(gpu, canvas, {
        autoResize: false,
        dpr: [1, 1.75],
        clearColor: [0, 0, 0, 0],
        alphaMode: "premultiplied",
      })

      fx = effect(gpu, prepareShader(sceneWgsl), { label: "scene", set: { scene } })

      const resize = () => {
        if (!surf || disposed) return
        const dpr = Math.min(window.devicePixelRatio, 1.75)
        surf.resize([Math.max(1, Math.round(window.innerWidth * dpr)), Math.max(1, Math.round(window.innerHeight * dpr))])
        if (reduced) drawStatic()
      }
      const ro = new ResizeObserver(resize)
      ro.observe(document.documentElement)
      cleanups.push(() => ro.disconnect())

      if (reduced) {
        resize()
        drawStatic()
      } else {
        resize()
        frameLoop(gpu, (currentFrame) => {
          if (disposed || document.hidden || !surf || !fx) return
          stepSpin()
          scene.time = performance.now() / 1000
          syncFromScroll()
          currentFrame.pass(surf, fx)
        })
      }

      gpu.lost.then(() => {
        if (disposed) return
        console.warn("[vgpu] device lost")
        setFailed(true)
      })
    }
    boot()

    return () => {
      disposed = true
      cleanups.forEach((fn) => fn())
      fx?.dispose()
      surf?.dispose()
      gpu?.dispose()
    }
  }, [canvasRef])

  return failed
}
