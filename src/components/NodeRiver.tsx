import { useEffect, useRef } from "react"

/**
 * NodeRiver — one fixed full-viewport canvas that owns the whole background
 * particle system. No SVGs, no per-section components: a single 72-node mesh
 * morphs between two formations as you scroll Hero → About.
 *
 *   progress 0 (Hero):  organic 3D-projected constellation at ~72% vw / 50% vh,
 *                       proximity triangulation in muted gray, blue + lime dots,
 *                       ambient drift + mouse parallax/repulsion.
 *   progress 1 (About): the same nodes unravel into a multi-strand S-curve river
 *                       down the right margin (x ≈ 85–96% vw), braided mesh kept
 *                       intact as they flow downward, lime tip at the bottom end.
 *
 * The mesh is recomputed every frame from live positions, so lines stretch and
 * untangle continuously — nothing ever breaks apart into a separate graphic.
 */

const NODE_COUNT = 72
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5))
const TWO_PI = Math.PI * 2

// Palette (spec)
const LINE_RGB = "150,150,150" // muted gray triangulation
const LINE_ALPHA = 0.25
const BLUE = "#2563eb"
const LIME = "#84cc16"

type NodeData = {
  // cluster: unit-space position (y up) + ambient drift params
  px: number
  py: number
  pz: number
  driftAmp: number
  driftSpeed: number
  phX: number
  phY: number
  // river: slot along the path, flow speed, strand phase, horizontal spread
  t0: number
  flow: number
  strandPhase: number
  ampScale: number
  spreadPx: number
  size: number
  lime: boolean
}

function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function clamp(v: number, lo: number, hi: number) {
  return v < lo ? lo : v > hi ? hi : v
}

function smoothstep(a: number, b: number, x: number) {
  const t = clamp((x - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}

/** Deterministic node table — same layout on every load. */
function buildNodes(): NodeData[] {
  const rand = mulberry32(0x5eed7a2c)
  const nodes: NodeData[] = []
  for (let i = 0; i < NODE_COUNT; i++) {
    // ~62% on the shell, rest scattered inside → organic constellation volume
    let x: number, y: number, z: number
    if (i % 8 !== 7) {
      const k = (i + 0.5) / NODE_COUNT
      y = 1 - 2 * k
      const r = Math.sqrt(Math.max(0, 1 - y * y))
      const th = GOLDEN_ANGLE * i + rand() * 0.35
      x = Math.cos(th) * r
      z = Math.sin(th) * r
    } else {
      const u = rand() * TWO_PI
      const v = rand() * 2 - 1
      const rr = Math.cbrt(rand()) * 0.85
      x = Math.cos(u) * Math.sqrt(1 - v * v) * rr
      y = v * rr
      z = Math.sin(u) * Math.sqrt(1 - v * v) * rr
    }

    // ~14% lime accents; the last 6 nodes are guaranteed at the river tip
    const isTip = i >= NODE_COUNT - 6
    const lime = isTip || rand() < 0.14

    nodes.push({
      px: x,
      py: y,
      pz: z,
      driftAmp: 0.035 + rand() * 0.05, // fraction of cluster radius
      driftSpeed: 0.25 + rand() * 0.45,
      phX: rand() * TWO_PI,
      phY: rand() * TWO_PI,
      t0: (i / NODE_COUNT + rand() * 0.6) % 1, // even base spacing + jitter
      flow: 0.8 + rand() * 0.5,                // × base river speed
      strandPhase: Math.floor(rand() * 4) * (TWO_PI / 4),
      ampScale: 0.72 + rand() * 0.36,
      spreadPx: rand() * 2 - 1,                // −1..1 × max node spread
      size: lime ? 2.6 : 1.8 + rand() * 1.4,
      lime,
    })
  }
  return nodes
}

export default function NodeRiver() {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext("2d")
    if (!ctx) return

    const nodes = buildNodes()
    let W = window.innerWidth
    let H = window.innerHeight
    let dpr = Math.min(window.devicePixelRatio || 1, 2)

    // ── scroll progress: hero (0) → about/mission (1), smoothed per frame ──
    const heroEl = document.getElementById("hero")
    const missionEl = document.getElementById("mission")
    let targetP = 0
    let p = 0
    const readProgress = () => {
      if (!heroEl || !missionEl) return
      const y = window.scrollY
      const heroTop = heroEl.getBoundingClientRect().top + y
      const missionTop = missionEl.getBoundingClientRect().top + y
      // morph begins as About enters the lower part of the viewport and is
      // complete once it has risen ~25% in — feels tied to the section change
      const start = missionTop - H * 0.78
      const end = missionTop - H * 0.24
      targetP = clamp((y + heroTop * 0 - start) / (end - start), 0, 1)
    }

    // ── pointer state (smoothed) for parallax + repulsion ──
    const mouse = { x: W * 0.5, y: H * 0.5, tx: W * 0.5, ty: H * 0.5, active: false }
    const onPointerMove = (e: PointerEvent) => {
      mouse.tx = e.clientX
      mouse.ty = e.clientY
      mouse.active = true
    }
    const onPointerLeave = () => {
      mouse.active = false
    }

    // ── sizing ──
    const resize = () => {
      W = window.innerWidth
      H = window.innerHeight
      dpr = Math.min(window.devicePixelRatio || 1, 2)
      canvas.width = Math.round(W * dpr)
      canvas.height = Math.round(H * dpr)
    }

    const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)")
    let disposed = false
    let raf = 0
    let last = performance.now()
    let time = 0 // frozen clock when reduced motion is on

    // Per-frame scratch (no allocation in the loop)
    const sx = new Float32Array(NODE_COUNT)
    const sy = new Float32Array(NODE_COUNT)
    const depth = new Float32Array(NODE_COUNT) // 0 far … 1 near, for parallax

    const frame = (now: number) => {
      if (disposed) return
      raf = requestAnimationFrame(frame)
      const dt = Math.min((now - last) / 1000, 0.05)
      last = now
      const reduced = reducedMotionQuery.matches
      if (!reduced) time += dt

      // exponential lerp toward the scroll target (frame-rate independent)
      p += (targetP - p) * (1 - Math.exp(-dt * 7))
      readProgress()

      // smoothed pointer
      const mEase = 1 - Math.exp(-dt * 10)
      mouse.x += (mouse.tx - mouse.x) * mEase
      mouse.y += (mouse.ty - mouse.y) * mEase

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, W, H)

      const m = smoothstep(0.05, 0.95, p) // eased morph factor for node positions
      const motion = reduced ? 0 : 1

      // ── cluster (state 0) params ──
      const cx0 = W * 0.72
      const cy0 = H * 0.5
      const R = Math.min(W * 0.2, H * 0.34)
      const rotY = time * 0.16 + 0.6
      const cosA = Math.cos(rotY)
      const sinA = Math.sin(rotY)

      // ── river (state 1) params: x oscillates across the 85–96% vw band ──
      const channelX = W * 0.905
      const amp = W * 0.055
      const wavelength = Math.max(300, H * 0.42)
      const riverTop = -H * 0.06
      const riverLen = H * 1.12
      const wavePhase = time * 0.22 * motion // crests travel downward

      // mouse parallax offset for the cluster (subtle, depth-weighted)
      const parX = clamp((mouse.x - cx0) * 0.035, -16, 16) * (mouse.active ? 1 : 0)
      const parY = clamp((mouse.y - cy0) * 0.035, -16, 16) * (mouse.active ? 1 : 0)
      // exponential lerp toward the scroll target (frame-rate independent)
      readProgress()
      p += (targetP - p) * (1 - Math.exp(-dt * 7))
      // ── compute every node's live position: lerp(cluster, river, m) ──
      for (let i = 0; i < NODE_COUNT; i++) {
        const n = nodes[i]

        // cluster target — rotate, perspective-project, ambient drift
        const rx = n.px * cosA + n.pz * sinA
        const rz = -n.px * sinA + n.pz * cosA
        const persp = 3 / Math.max(0.6, 3 - rz * 0.9)
        let cxx = cx0 + rx * R * persp
        let cyy = cy0 - n.py * R * persp
        if (motion) {
          cxx += Math.sin(time * n.driftSpeed + n.phX) * n.driftAmp * R
          cyy += Math.cos(time * n.driftSpeed * 0.83 + n.phY) * n.driftAmp * R * 0.85
        }

        // river target — flow downward along the multi-strand S-curve
        const t = (n.t0 + time * 0.045 * n.flow * motion) % 1
        const ry = riverTop + t * riverLen
        const phase = ((ry - riverTop) / wavelength) * TWO_PI + wavePhase + n.strandPhase
        let rxx = channelX + amp * Math.sin(phase) * n.ampScale + n.spreadPx * W * 0.012
        // tip nodes hug the curve's bottom end so the lime head stays tight
        if (n.lime && t > 0.965) rxx = channelX + amp * Math.sin(phase) * 0.4

        // depth weight: near points parallax more than far ones
        const dN = clamp((persp - 1) / 1.2, 0, 1)
        depth[i] = dN

        // parallax on the cluster portion, depth-weighted, fading out as it rivers
        const par = 1 - m
        let x = cxx + (rxx - cxx) * m + parX * dN * par
        let y = cyy + (ry - cyy) * m + parY * dN * par

        // mouse repulsion — strongest in the cluster state, fades into the river
        if (mouse.active && motion) {
          const dx = x - mouse.x
          const dy = y - mouse.y
          const d2 = dx * dx + dy * dy
          const RAD = 130
          if (d2 < RAD * RAD && d2 > 0.01) {
            const d = Math.sqrt(d2)
            const f = ((RAD - d) / RAD) ** 2 * 26 * (1 - m * 0.75) * (0.35 + dN * 0.65)
            x += (dx / d) * f
            y += (dy / d) * f
          }
        }

        sx[i] = x
        sy[i] = y
      }

      // ── triangulation mesh: proximity links, recomputed every frame ──
      const D = 190 - 105 * m // link distance shrinks as the web braids tighter
      const lineFade = 1 - smoothstep(0.85, 1, p) * 0.35 // slightly quieter in river
      ctx.lineWidth = 1
      for (let i = 0; i < NODE_COUNT; i++) {
        for (let j = i + 1; j < NODE_COUNT; j++) {
          const dx = sx[i] - sx[j]
          const dy = sy[i] - sy[j]
          const d2 = dx * dx + dy * dy
          if (d2 >= D * D) continue
          const a = LINE_ALPHA * (1 - Math.sqrt(d2) / D) * lineFade
          if (a <= 0.004) continue
          ctx.strokeStyle = `rgba(${LINE_RGB},${a.toFixed(3)})`
          ctx.beginPath()
          ctx.moveTo(sx[i], sy[i])
          ctx.lineTo(sx[j], sy[j])
          ctx.stroke()
        }
      }

      // ── node dots: blue #2563eb with lime #84cc16 accents ──
      for (let i = 0; i < NODE_COUNT; i++) {
        const n = nodes[i]
        const x = sx[i]
        const y = sy[i]
        if (x < -20 || x > W + 20 || y < -20 || y > H + 20) continue

        // cluster dots fade a touch as they unspool; river tip glows in with p
        let alpha = 0.9 * (1 - m * 0.35)
        if (n.lime && t_isTip(i)) {
          alpha = Math.max(alpha, smoothstep(0.7, 1, p))
        }

        // lime tip halo at the leading end of the river
        if (n.lime && m > 0.5) {
          const glow = (m - 0.5) * 2 * 0.3
          ctx.fillStyle = `rgba(132,204,22,${glow.toFixed(3)})`
          ctx.beginPath()
          ctx.arc(x, y, n.size * 3.4, 0, TWO_PI)
          ctx.fill()
        }

        ctx.fillStyle = n.lime ? LIME : BLUE
        ctx.globalAlpha = alpha
        ctx.beginPath()
        ctx.arc(x, y, n.size * (1 - m * 0.25), 0, TWO_PI)
        ctx.fill()
      }
      ctx.globalAlpha = 1

      // ── lime head: bright core tracking the curve's bottom tip ──
      if (p > 0.45) {
        const tipA = smoothstep(0.45, 0.95, p)
        const tipY = riverTop + riverLen * 1.0
        const tipX = channelX + amp * Math.sin(((tipY - riverTop) / wavelength) * TWO_PI + wavePhase)
        ctx.fillStyle = `rgba(132,204,22,${(0.5 * tipA).toFixed(3)})`
        ctx.beginPath()
        ctx.arc(tipX, Math.min(tipY, H - 8), 9, 0, TWO_PI)
        ctx.fill()
        ctx.fillStyle = `rgba(132,204,22,${tipA.toFixed(3)})`
        ctx.beginPath()
        ctx.arc(tipX, Math.min(tipY, H - 8), 3.5, 0, TWO_PI)
        ctx.fill()
      }
    }

    resize()
    readProgress()
    p = targetP // start settled at the correct formation, no boot-time morph
    raf = requestAnimationFrame(frame)

    window.addEventListener("resize", resize)
    window.addEventListener("pointermove", onPointerMove, { passive: true })
    document.documentElement.addEventListener("pointerleave", onPointerLeave)
    reducedMotionQuery.addEventListener?.("change", readProgress)

    return () => {
      disposed = true
      cancelAnimationFrame(raf)
      window.removeEventListener("resize", resize)
      window.removeEventListener("pointermove", onPointerMove)
      document.documentElement.removeEventListener("pointerleave", onPointerLeave)
      reducedMotionQuery.removeEventListener?.("change", readProgress)
    }
  }, [])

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
