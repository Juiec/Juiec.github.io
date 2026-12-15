import { useEffect, useRef, useSyncExternalStore } from "react"
import { useBreakpoint } from "../hooks/useBreakpoint"

/**
 * Scroll-driven "node-to-wave" transition.
 *
 * A lime anchor node sits at the Hero's focal point (right column centre).
 * As you scroll down, a thread unspools from that node into a slimmer
 * vertical wave channel along the right side of the page; a lime pulse
 * travels down the channel in sync with scroll progress, and small
 * checkpoints light up as each section is passed.
 *
 * Motion is pure stroke-dashoffset + transform (no scroll-time filters).
 * prefers-reduced-motion renders the node and wave statically.
 */

const SECTION_IDS = ["hero", "mission", "projects", "skills", "contact"]
const INK = "#111110"
const LIME = "#e8ff5a"
const PULSE_LEN = 90
const WAVELENGTH = 340
const STEP = 6
const SVGNS = "http://www.w3.org/2000/svg"

function subscribeMotion(notify: () => void) {
  const query = window.matchMedia("(prefers-reduced-motion: reduce)")
  query.addEventListener("change", notify)
  return () => query.removeEventListener("change", notify)
}

function useReducedMotion() {
  return useSyncExternalStore(
    subscribeMotion,
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    () => true,
  )
}

function clamp(v: number, mn: number, mx: number) {
  return Math.min(Math.max(v, mn), mx)
}

export default function ScrollWave() {
  const { md: isMobile } = useBreakpoint()
  const reducedMotion = useReducedMotion()
  const svgRef = useRef<SVGSVGElement>(null)
  const groupRef = useRef<SVGGElement>(null)
  const mainRef = useRef<SVGPathElement>(null)
  const pulseRef = useRef<SVGPathElement>(null)
  const gradRef = useRef<SVGLinearGradientElement>(null)
  const cpGroupRef = useRef<SVGGElement>(null)
  const anchorRef = useRef<SVGGElement>(null)

  useEffect(() => {
    if (isMobile) return
    const svg = svgRef.current
    const group = groupRef.current
    const main = mainRef.current
    const pulse = pulseRef.current
    const grad = gradRef.current
    const cpGroup = cpGroupRef.current
    const anchor = anchorRef.current
    if (!svg || !group || !main || !pulse || !grad || !cpGroup || !anchor) return

    let disposed = false
    let raf = 0
    let rebuildQueued = false
    let totalLen = 0
    let amp = 40
    const checkpoints: { y: number; el: SVGCircleElement }[] = []

    // Path y increases monotonically, so binary-search the length at a given y.
    const lengthAtY = (targetY: number) => {
      let lo = 0
      let hi = totalLen
      for (let i = 0; i < 26; i++) {
        const mid = (lo + hi) / 2
        if (main.getPointAtLength(mid).y < targetY) lo = mid
        else hi = mid
      }
      return (lo + hi) / 2
    }

    const applyScroll = () => {
      const docH = document.documentElement.scrollHeight
      const max = Math.max(1, docH - window.innerHeight)
      const p = clamp(window.scrollY / max, 0, 1)

      if (reducedMotion) {
        main.style.strokeDasharray = "none"
        main.style.strokeDashoffset = "0"
        pulse.style.display = "none"
        group.style.transform = ""
        for (const cp of checkpoints) {
          cp.el.setAttribute("fill", "transparent")
          cp.el.setAttribute("opacity", "0.35")
          cp.el.setAttribute("r", "3.5")
        }
        return
      }

      // Unspool: draw the thread from the node downward with scroll progress
      main.style.strokeDasharray = `${totalLen} ${totalLen}`
      main.style.strokeDashoffset = String(totalLen * (1 - p))

      // Lime pulse travelling down the channel, kept inside the drawn region
      const d = clamp(p * totalLen - PULSE_LEN * 0.5, 0, Math.max(0, totalLen - PULSE_LEN))
      pulse.style.strokeDasharray = `${PULSE_LEN} ${totalLen}`
      pulse.style.strokeDashoffset = String(-d)

      // Section checkpoints echo the rhythm as each section is passed
      const passedY = window.scrollY + window.innerHeight * 0.45
      for (const cp of checkpoints) {
        const passed = passedY >= cp.y
        cp.el.setAttribute("fill", passed ? LIME : "transparent")
        cp.el.setAttribute("opacity", passed ? "0.9" : "0.35")
        cp.el.setAttribute("r", passed ? "4.5" : "3.5")
      }

      // Gentle phase sway of the whole wave with scroll
      group.style.transform = `translateX(${(Math.sin(p * Math.PI * 2) * amp * 0.3).toFixed(1)}px)`
    }

    const build = () => {
      const W = window.innerWidth
      const docH = Math.max(document.documentElement.scrollHeight, window.innerHeight)
      svg.setAttribute("viewBox", `0 0 ${W} ${docH}`)
      svg.style.height = `${docH}px`

      const hero = document.getElementById("hero")
      const hr = hero?.getBoundingClientRect()
      const scrollY = window.scrollY
      // Focal origin: where the eye lands in the Hero's right column
      const nodeX = hr ? hr.left + hr.width * 0.77 : W * 0.77
      const nodeY = hr ? hr.top + scrollY + hr.height * 0.5 : window.innerHeight * 0.5
      // Slimmer side footprint: channel band ≈ half the Hero graphic's width
      const graphicW = hr ? hr.width * 0.45 : W * 0.3
      amp = clamp(graphicW * 0.14, 26, 64)
      const channelX = Math.min(W - amp - 24, hr ? hr.right - 36 : W * 0.87)
      const entryY = nodeY + 170

      const pts: string[] = []
      // Thread from the anchor node into the channel (sampled cubic bezier)
      const p1x = nodeX + (channelX - nodeX) * 0.1
      const p1y = nodeY + 70
      const p2x = channelX
      const p2y = entryY - 110
      for (let i = 0; i <= 24; i++) {
        const t = i / 24
        const mt = 1 - t
        const x = mt ** 3 * nodeX + 3 * mt * mt * t * p1x + 3 * mt * t * t * p2x + t ** 3 * channelX
        const y = mt ** 3 * nodeY + 3 * mt * mt * t * p1y + 3 * mt * t * t * p2y + t ** 3 * entryY
        pts.push(`${x.toFixed(1)},${y.toFixed(1)}`)
      }
      // Vertical wave down the right side
      const bottomY = docH - 90
      for (let y = entryY; y <= bottomY; y += STEP) {
        const x = channelX + amp * Math.sin(((y - entryY) / WAVELENGTH) * Math.PI * 2)
        pts.push(`${x.toFixed(1)},${y.toFixed(1)}`)
      }
      const d = `M${pts.join("L")}`
      main.setAttribute("d", d)
      pulse.setAttribute("d", d)
      totalLen = main.getTotalLength()

      // Lime → ink tie-in from the origin node into the wave
      grad.setAttribute("x1", String(nodeX))
      grad.setAttribute("y1", String(nodeY))
      grad.setAttribute("x2", String(channelX))
      grad.setAttribute("y2", String(entryY + 320))

      // Anchor node (source point) — stays fixed, outside the sway group
      anchor.replaceChildren()
      const halo = document.createElementNS(SVGNS, "circle")
      halo.setAttribute("cx", String(nodeX))
      halo.setAttribute("cy", String(nodeY))
      halo.setAttribute("r", "13")
      halo.setAttribute("fill", LIME)
      halo.setAttribute("opacity", "0.16")
      const dot = document.createElementNS(SVGNS, "circle")
      dot.setAttribute("cx", String(nodeX))
      dot.setAttribute("cy", String(nodeY))
      dot.setAttribute("r", "4.5")
      dot.setAttribute("fill", LIME)
      dot.setAttribute("stroke", INK)
      dot.setAttribute("stroke-width", "1")
      anchor.append(halo, dot)

      // Section checkpoints along the wave
      cpGroup.replaceChildren()
      checkpoints.length = 0
      for (const id of SECTION_IDS) {
        const el = document.getElementById(id)
        if (!el) continue
        const y = el.getBoundingClientRect().top + scrollY + 56
        if (y < entryY || y > bottomY) continue
        const pt = main.getPointAtLength(lengthAtY(y))
        const c = document.createElementNS(SVGNS, "circle")
        c.setAttribute("cx", pt.x.toFixed(1))
        c.setAttribute("cy", pt.y.toFixed(1))
        c.setAttribute("r", "3.5")
        c.setAttribute("fill", "transparent")
        c.setAttribute("stroke", INK)
        c.setAttribute("stroke-width", "1.2")
        c.setAttribute("opacity", "0.35")
        c.style.transition = "opacity 0.35s, fill 0.35s"
        cpGroup.appendChild(c)
        checkpoints.push({ y, el: c })
      }

      applyScroll()
    }

    const onScroll = () => {
      if (raf) return
      raf = requestAnimationFrame(() => {
        raf = 0
        if (!disposed) applyScroll()
      })
    }

    const queueRebuild = () => {
      if (rebuildQueued) return
      rebuildQueued = true
      requestAnimationFrame(() => {
        rebuildQueued = false
        if (!disposed) build()
      })
    }

    const observer = new ResizeObserver(queueRebuild)
    observer.observe(document.documentElement)
    window.addEventListener("scroll", onScroll, { passive: true })
    window.addEventListener("resize", queueRebuild)

    build()

    return () => {
      disposed = true
      cancelAnimationFrame(raf)
      observer.disconnect()
      window.removeEventListener("scroll", onScroll)
      window.removeEventListener("resize", queueRebuild)
    }
  }, [isMobile, reducedMotion])

  if (isMobile) return null

  return (
    <svg
      ref={svgRef}
      aria-hidden
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        width: "100%",
        pointerEvents: "none",
        zIndex: 0,
      }}
    >
      <defs>
        <linearGradient
          ref={gradRef}
          id="scroll-wave-grad"
          gradientUnits="userSpaceOnUse"
          x1="0"
          y1="0"
          x2="0"
          y2="1"
        >
          <stop offset="0" stopColor={LIME} stopOpacity="0.85" />
          <stop offset="0.18" stopColor={LIME} stopOpacity="0.4" />
          <stop offset="1" stopColor={INK} stopOpacity="0.55" />
        </linearGradient>
      </defs>
      <g ref={groupRef}>
        <path
          ref={mainRef}
          fill="none"
          stroke="url(#scroll-wave-grad)"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path ref={pulseRef} fill="none" stroke={LIME} strokeWidth="2.5" strokeLinecap="round" />
        <g ref={cpGroupRef} />
      </g>
      <g ref={anchorRef} />
    </svg>
  )
}
