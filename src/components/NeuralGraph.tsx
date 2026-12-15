import { useEffect, useRef, useSyncExternalStore } from "react"
import * as THREE from "three"
import { useBreakpoint } from "../hooks/useBreakpoint"

/**
 * Ambient "knowledge graph" constellation for the Hero's right column.
 * Pure client-side WebGL (three.js) — no server compute, no Vercel config.
 * Ink nodes/edges on the paper background, lime signal pulses travelling
 * along edges. Renderer setup mirrors HoverSlider.tsx: alpha canvas,
 * capped pixel ratio, full disposal on unmount.
 */

const INK = 0x111110
const LIME = 0xe8ff5a
const RADIUS = 2.2
const LINK_DIST = 1.5
const SHOW_SIGNALS = true // lime pulses along edges — toggle independently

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

function makeDotTexture() {
  const c = document.createElement("canvas")
  c.width = c.height = 64
  const ctx = c.getContext("2d")!
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32)
  g.addColorStop(0, "rgba(255,255,255,1)")
  g.addColorStop(0.5, "rgba(255,255,255,0.9)")
  g.addColorStop(1, "rgba(255,255,255,0)")
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 64, 64)
  return new THREE.CanvasTexture(c)
}

const NODE_VERTEX = /* glsl */ `
attribute float aPhase;
uniform float uTime;
varying float vPulse;
void main() {
  vPulse = 0.5 + 0.5 * sin(uTime * 1.2 + aPhase);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = (0.07 + 0.05 * vPulse) * (300.0 / -mv.z);
  gl_Position = projectionMatrix * mv;
}
`

const NODE_FRAGMENT = /* glsl */ `
uniform sampler2D uMap;
uniform vec3 uColor;
varying float vPulse;
void main() {
  vec4 tex = texture2D(uMap, gl_PointCoord);
  gl_FragColor = vec4(uColor, tex.a * (0.5 + 0.5 * vPulse));
}
`

const EDGE_VERTEX = /* glsl */ `
attribute float aPhase;
uniform float uTime;
varying float vPulse;
void main() {
  vPulse = 0.5 + 0.5 * sin(uTime * 0.8 + aPhase);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

const EDGE_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
varying float vPulse;
void main() {
  gl_FragColor = vec4(uColor, 0.06 + 0.14 * vPulse);
}
`

const SIGNAL_VERTEX = /* glsl */ `
attribute vec3 aStart;
attribute vec3 aEnd;
attribute float aPhase;
uniform float uTime;
varying float vFade;
void main() {
  float t = fract(uTime * 0.25 + aPhase);
  vFade = sin(t * 3.14159265);
  vec3 pos = mix(aStart, aEnd, t);
  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  gl_PointSize = 0.055 * (300.0 / -mv.z);
  gl_Position = projectionMatrix * mv;
}
`

const SIGNAL_FRAGMENT = /* glsl */ `
uniform sampler2D uMap;
uniform vec3 uColor;
varying float vFade;
void main() {
  vec4 tex = texture2D(uMap, gl_PointCoord);
  gl_FragColor = vec4(uColor, tex.a * vFade * 0.9);
}
`

export default function NeuralGraph() {
  const reducedMotion = useReducedMotion()
  const { sm } = useBreakpoint()
  const nodeCount = sm ? 70 : 140
  const mountRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const mount = mountRef.current
    if (!mount) return
    let disposed = false
    let W = Math.max(1, mount.clientWidth)
    let H = Math.max(1, mount.clientHeight)
    let raf = 0

    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true })
    } catch {
      return // no WebGL → silently skip
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.setClearColor(0x000000, 0)
    Object.assign(renderer.domElement.style, {
      position: "absolute",
      inset: "0",
      width: "100%",
      height: "100%",
      pointerEvents: "none",
    })
    mount.appendChild(renderer.domElement)
    renderer.setSize(W, H, false)

    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(45, W / H, 0.1, 100)
    camera.position.z = 6

    // --- nodes: uniform scatter inside a sphere ---
    const positions = new Float32Array(nodeCount * 3)
    for (let i = 0; i < nodeCount; i++) {
      const r = RADIUS * Math.cbrt(Math.random())
      const theta = Math.random() * Math.PI * 2
      const phi = Math.acos(2 * Math.random() - 1)
      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta)
      positions[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta)
      positions[i * 3 + 2] = r * Math.cos(phi)
    }
    const phases = new Float32Array(nodeCount)
    for (let i = 0; i < nodeCount; i++) phases[i] = Math.random() * Math.PI * 2

    const nodeGeo = new THREE.BufferGeometry()
    nodeGeo.setAttribute("position", new THREE.BufferAttribute(positions, 3))
    nodeGeo.setAttribute("aPhase", new THREE.BufferAttribute(phases, 1))

    const dot = makeDotTexture()
    const nodeMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uMap: { value: dot },
        uColor: { value: new THREE.Color(INK) },
      },
      vertexShader: NODE_VERTEX,
      fragmentShader: NODE_FRAGMENT,
      transparent: true,
      depthWrite: false,
    })
    const nodes = new THREE.Points(nodeGeo, nodeMat)

    // --- edges: connect each node to neighbours within LINK_DIST ---
    const edgeIdx: number[] = []
    for (let i = 0; i < nodeCount; i++) {
      for (let j = i + 1; j < nodeCount; j++) {
        const dx = positions[i * 3] - positions[j * 3]
        const dy = positions[i * 3 + 1] - positions[j * 3 + 1]
        const dz = positions[i * 3 + 2] - positions[j * 3 + 2]
        if (dx * dx + dy * dy + dz * dz < LINK_DIST * LINK_DIST) {
          edgeIdx.push(i, j)
        }
      }
    }
    const edgeCount = edgeIdx.length / 2
    const edgePos = new Float32Array(edgeCount * 6)
    const edgePhase = new Float32Array(edgeCount * 2)
    for (let e = 0; e < edgeCount; e++) {
      const i = edgeIdx[e * 2]
      const j = edgeIdx[e * 2 + 1]
      for (let k = 0; k < 3; k++) {
        edgePos[e * 6 + k] = positions[i * 3 + k]
        edgePos[e * 6 + 3 + k] = positions[j * 3 + k]
      }
      edgePhase[e * 2] = phases[i]
      edgePhase[e * 2 + 1] = phases[j]
    }
    const edgeGeo = new THREE.BufferGeometry()
    edgeGeo.setAttribute("position", new THREE.BufferAttribute(edgePos, 3))
    edgeGeo.setAttribute("aPhase", new THREE.BufferAttribute(edgePhase, 1))
    const edgeMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(INK) } },
      vertexShader: EDGE_VERTEX,
      fragmentShader: EDGE_FRAGMENT,
      transparent: true,
      depthWrite: false,
    })
    const edges = new THREE.LineSegments(edgeGeo, edgeMat)

    // --- lime signal pulses: one particle per edge, lerping endpoints ---
    let signalGeo: THREE.BufferGeometry | null = null
    let signalMat: THREE.ShaderMaterial | null = null
    let signals: THREE.Points | null = null
    if (SHOW_SIGNALS && edgeCount > 0) {
      const sigPos = new Float32Array(edgeCount * 3) // placeholder; shader computes position
      const aStart = new Float32Array(edgeCount * 3)
      const aEnd = new Float32Array(edgeCount * 3)
      const aPhase = new Float32Array(edgeCount)
      for (let e = 0; e < edgeCount; e++) {
        for (let k = 0; k < 3; k++) {
          aStart[e * 3 + k] = edgePos[e * 6 + k]
          aEnd[e * 3 + k] = edgePos[e * 6 + 3 + k]
        }
        aPhase[e] = Math.random()
      }
      signalGeo = new THREE.BufferGeometry()
      signalGeo.setAttribute("position", new THREE.BufferAttribute(sigPos, 3))
      signalGeo.setAttribute("aStart", new THREE.BufferAttribute(aStart, 3))
      signalGeo.setAttribute("aEnd", new THREE.BufferAttribute(aEnd, 3))
      signalGeo.setAttribute("aPhase", new THREE.BufferAttribute(aPhase, 1))
      signalMat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uMap: { value: dot },
          uColor: { value: new THREE.Color(LIME) },
        },
        vertexShader: SIGNAL_VERTEX,
        fragmentShader: SIGNAL_FRAGMENT,
        transparent: true,
        depthWrite: false,
      })
      signals = new THREE.Points(signalGeo, signalMat)
    }

    const group = new THREE.Group()
    group.add(nodes, edges)
    if (signals) group.add(signals)
    scene.add(group)

    // --- mouse parallax: ease toward pointer, blended with base spin ---
    const target = { x: 0, y: 0 }
    const parallax = { x: 0, y: 0 }
    const onMove = (e: PointerEvent) => {
      const r = mount.getBoundingClientRect()
      target.x = ((e.clientX - r.left) / r.width - 0.5) * 0.4
      target.y = ((e.clientY - r.top) / r.height - 0.5) * 0.4
    }
    window.addEventListener("pointermove", onMove)

    // --- resize ---
    const onResize = () => {
      W = Math.max(1, mount.clientWidth)
      H = Math.max(1, mount.clientHeight)
      camera.aspect = W / H
      camera.updateProjectionMatrix()
      renderer.setSize(W, H, false)
      // Fit the sphere to the container regardless of aspect: narrow columns
      // scale the group down instead of clipping the sphere's sides.
      const halfH = Math.tan((camera.fov * Math.PI) / 360) * camera.position.z
      const fit = Math.min(halfH, halfH * camera.aspect) / RADIUS
      group.scale.setScalar(Math.min(1, fit * 0.85))
    }
    const observer = new ResizeObserver(onResize)
    observer.observe(mount)

    // --- animation loop ---
    let spinY = 0
    const tick = () => {
      raf = requestAnimationFrame(tick)
      const t = performance.now() / 1000
      nodeMat.uniforms.uTime.value = t
      edgeMat.uniforms.uTime.value = t
      if (signalMat) signalMat.uniforms.uTime.value = t

      spinY += 0.0012 // lazy spin, kept under ~0.002 rad/frame
      parallax.x += (target.x - parallax.x) * 0.03
      parallax.y += (target.y - parallax.y) * 0.03
      group.rotation.y = spinY + parallax.x
      group.rotation.x = Math.sin(t * 0.1) * 0.08 + parallax.y

      renderer.render(scene, camera)
    }

    const start = () => {
      if (!raf && !disposed) raf = requestAnimationFrame(tick)
    }
    const stop = () => {
      cancelAnimationFrame(raf)
      raf = 0
    }

    if (reducedMotion) {
      renderer.render(scene, camera) // one static frame, no loop
    } else {
      start()
    }

    // --- pause when tab hidden ---
    const onVisibility = () => {
      if (reducedMotion) return
      if (document.hidden) stop()
      else start()
    }
    document.addEventListener("visibilitychange", onVisibility)

    return () => {
      disposed = true
      stop()
      observer.disconnect()
      window.removeEventListener("pointermove", onMove)
      document.removeEventListener("visibilitychange", onVisibility)
      nodeGeo.dispose()
      nodeMat.dispose()
      edgeGeo.dispose()
      edgeMat.dispose()
      signalGeo?.dispose()
      signalMat?.dispose()
      dot.dispose()
      renderer.dispose()
      renderer.domElement.remove()
    }
  }, [nodeCount, reducedMotion])

  return <div ref={mountRef} style={{ position: "absolute", inset: 0 }} aria-hidden />
}
