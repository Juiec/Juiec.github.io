// scene.wgsl — lean node network → river, one fullscreen fragment effect.
//
// 15 nodes: 1 central white hub (#FFFFFF, ~1.5x, anchor rendered first),
// 4 inner nodes, 10 outer nodes. 25 explicit edges — each node links to
// its nearest neighbours, so very few lines are drawn or untangled.
// Node colour #002DA5, edges dark slate, lime tip #D9F94C.
//
// NODE_COUNT / EDGE_COUNT / NODE_POS / EDGES are baked here; keep them in
// sync with src/vgpu/config.ts.

const NODE_COUNT = 15u;
const EDGE_COUNT = 25u;

// Node 0 = central hub at the origin. 1–4 = inner ring. 5–14 = outer ring.
const NODE_POS = array<vec3f, 15>(
  vec3f(0.00, 0.00, 0.00),    // 0 central hub (white)
  vec3f(0.85, 0.30, 0.45),    // 1 inner
  vec3f(-0.75, 0.50, -0.35),  // 2 inner
  vec3f(0.35, -0.85, 0.50),   // 3 inner
  vec3f(-0.45, -0.55, -0.75), // 4 inner
  vec3f(1.90, 0.55, 0.25),    // 5 outer
  vec3f(1.15, -1.35, -0.55),  // 6 outer
  vec3f(0.25, 1.85, 0.45),    // 7 outer
  vec3f(-1.55, 1.15, 0.20),   // 8 outer
  vec3f(-2.00, -0.45, -0.50), // 9 outer
  vec3f(-1.05, -1.60, 0.75),  // 10 outer
  vec3f(0.85, 0.95, -1.75),   // 11 outer
  vec3f(-0.65, 1.45, -1.50),  // 12 outer
  vec3f(1.55, -0.75, 1.35),   // 13 outer
  vec3f(0.45, -1.95, -1.15)   // 14 outer
);

// Each node keeps ~2 nearest-neighbour links; the hub radiates to the ring.
const EDGES = array<vec2u, 25>(
  vec2u(0u, 1u), vec2u(0u, 2u), vec2u(0u, 3u), vec2u(0u, 4u), // hub → inner
  vec2u(1u, 5u), vec2u(1u, 13u), vec2u(1u, 7u),
  vec2u(2u, 4u), vec2u(2u, 8u), vec2u(2u, 12u),
  vec2u(3u, 6u), vec2u(3u, 10u), vec2u(3u, 13u), vec2u(3u, 14u),
  vec2u(4u, 9u), vec2u(4u, 10u),
  vec2u(5u, 6u), vec2u(5u, 13u),
  vec2u(6u, 14u),
  vec2u(7u, 8u), vec2u(7u, 11u),
  vec2u(8u, 9u), vec2u(8u, 12u),
  vec2u(9u, 10u),
  vec2u(11u, 12u)
);

struct Scene {
  viewport: vec2f,     // css pixels
  center: vec2f,       // hero mesh centre, css px (y down)
  channelX: f32,       // river channel x, css px
  amp: f32,            // river wave amplitude, px
  wavelength: f32,     // river wave wavelength, px
  riverTop: f32,       // river start y, px
  riverBottom: f32,    // river end y, px
  tipY: f32,           // lime tip y, px
  scale: f32,          // px per scene unit
  focal: f32,          // perspective focal length, scene units
  time: f32,           // seconds (frozen when reduced motion)
  unravel: f32,        // 0..1 across the hero→about scroll range
  pageProgress: f32,   // 0..1 across the whole page
  spinX: f32,
  spinY: f32,
  motion: f32,         // 1 = animate, 0 = static/reduced
  ink: vec3f,          // dark slate (edges, river stroke)
  slate: vec3f,        // secondary slate
  lime: vec3f,         // #D9F94C accent
  nodeColor: vec3f,    // #002DA5 node dots
}

@group(0) @binding(0) var<uniform> scene: Scene;

fn hash(n: f32) -> f32 {
  return fract(sin(n) * 43758.5453123);
}

fn rotY(a: f32) -> mat3x3f {
  let s = sin(a);
  let c = cos(a);
  return mat3x3f(vec3f(c, 0.0, -s), vec3f(0.0, 1.0, 0.0), vec3f(s, 0.0, c));
}

fn rotX(a: f32) -> mat3x3f {
  let s = sin(a);
  let c = cos(a);
  return mat3x3f(vec3f(1.0, 0.0, 0.0), vec3f(0.0, c, s), vec3f(0.0, -s, c));
}

fn segDist(p: vec2f, a: vec2f, b: vec2f) -> f32 {
  let ab = b - a;
  let t = clamp(dot(p - a, ab) / max(1e-6, dot(ab, ab)), 0.0, 1.0);
  return length(p - (a + ab * t));
}

struct NodeState {
  screen: vec2f,
  size: f32,
  alpha: f32,
  isRiver: f32,
}

// Shared transform: hub-first layout → fold toward the hub → flow into the
// river slot. Used by both node dots and edge links so they stay in sync.
fn nodeTransform(i: u32) -> NodeState {
  let fi = f32(i);
  let seed = hash(fi * 12.9898 + 78.233);
  var mp = NODE_POS[i];
  if (i != 0u) {
    mp += vec3f(
      sin(scene.time * 0.55 + seed * 6.2831),
      sin(scene.time * 0.47 + seed * 12.566),
      sin(scene.time * 0.61 + seed * 18.85)
    ) * (0.07 * scene.motion);
  }

  // Fold: outer links pull inward toward the central hub as the scroll starts.
  let fold = smoothstep(0.0, 0.55, scene.unravel);
  mp = mix(mp, mp * 0.15, fold);

  let rot = rotY(scene.spinY) * rotX(scene.spinX);
  let rp = rot * mp;
  let persp = scene.focal / max(0.6, scene.focal - rp.z);
  let meshScreen = scene.center + vec2f(rp.x, -rp.y) * scene.scale * persp;

  // River slot: slow downward drift, looping, swaying gently with the curve.
  let stagger = fract(seed * 7.31);
  let drift = scene.time * 0.016 * scene.motion;
  let t = fract(stagger + drift);
  let ry = mix(scene.riverTop, scene.riverBottom, t);
  let rx = scene.channelX
    + scene.amp * sin((ry - scene.riverTop) / 340.0 * 6.2831 + seed * 0.9)
    + scene.amp * 0.22 * sin(scene.time * 0.3 * scene.motion + seed * 6.2831);
  let riverScreen = vec2f(rx, ry);

  // Cascade: nodes unspool one after another; the hub stays as the source.
  var uu = 0.0;
  if (i != 0u) {
    let flow = smoothstep(0.22, 1.0, scene.unravel);
    uu = clamp(flow * 1.45 - stagger * 0.45, 0.0, 1.0);
    uu = smoothstep(0.0, 1.0, uu);
  }
  let screen = mix(meshScreen, riverScreen, uu);

  var alpha = 0.8 * (1.0 - fold);
  if (i != 0u) {
    let riverAlpha =
      0.55 *
      smoothstep(0.0, 0.12, t) *
      smoothstep(0.0, 0.12, 1.0 - t) *
      smoothstep(0.3, 0.8, scene.unravel);
    alpha = mix(alpha, riverAlpha, uu);
  } else {
    alpha = 0.95;
  }

  var size = 2.4;
  if (i >= 1u && i <= 4u) {
    size = 2.9; // inner ring slightly larger
  }
  if (i == 0u) {
    size = 4.2; // central hub ~1.5x
  }
  size = mix(size, size * 0.72, uu);

  return NodeState(screen, size, alpha, uu);
}

// The river curve is single-valued in y, so its x is closed-form — cheap to
// evaluate per fragment with a slope-corrected distance.
fn curveX(y: f32) -> f32 {
  let phase = (y - scene.riverTop) / 340.0 * 6.2831 + scene.time * 0.2 * scene.motion;
  return scene.channelX + scene.amp * sin(phase);
}

// Premultiplied source-over compositing.
fn over(dst: vec4f, src: vec4f) -> vec4f {
  return vec4f(src.rgb + dst.rgb * (1.0 - src.a), src.a + dst.a * (1.0 - src.a));
}

@fragment
fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let px = uv * scene.viewport;
  var acc = vec4f(0.0, 0.0, 0.0, 0.0);

  let meshR = scene.scale * 3.6;
  let inHero = length(px - scene.center) < meshR;
  let riverBase = smoothstep(0.15, 0.75, scene.unravel);
  let inRiver =
    riverBase > 0.01 &&
    px.y > scene.riverTop - 90.0 &&
    px.y < scene.riverBottom + 90.0 &&
    abs(px.x - scene.channelX) < scene.amp * 2.4 + 40.0;

  // Thread from the hub into the river, revealed by scroll progress.
  let threadP = smoothstep(0.02, 0.5, scene.unravel);
  let inThread =
    threadP > 0.01 &&
    scene.center.y > -80.0 &&
    px.x > min(scene.center.x, scene.channelX) - 40.0 &&
    px.x < max(scene.center.x, scene.channelX) + 40.0 &&
    px.y > min(scene.center.y, scene.riverTop) - 40.0 &&
    px.y < max(scene.center.y, scene.riverTop) + 60.0;

  // Skip all work outside the regions — most of the page is cheap.
  if (!inHero && !inRiver && !inThread) {
    return acc;
  }

  // --- thread: quadratic bezier hub → river entry, drawn as scroll pays out ---
  if (inThread) {
    let p0 = scene.center;
    let p1 = vec2f(mix(scene.center.x, scene.channelX, 0.25), scene.center.y + 140.0);
    let p2 = vec2f(scene.channelX, scene.riverTop + 40.0);
    var t = 0.5;
    for (var k = 0; k < 8; k++) {
      let mt = 1.0 - t;
      let q = mt * mt * p0 + 2.0 * mt * t * p1 + t * t * p2;
      let dq = 2.0 * mt * (p1 - p0) + 2.0 * t * (p2 - p1);
      let denom = max(1e-4, dot(dq, dq));
      t = clamp(t - dot(px - q, dq) / denom, 0.0, 1.0);
    }
    let mt = 1.0 - t;
    let q = mt * mt * p0 + 2.0 * mt * t * p1 + t * t * p2;
    let d = length(px - q);
    let reveal = 1.0 - smoothstep(threadP - 0.02, threadP + 0.02, t);
    let lineA = (1.0 - smoothstep(0.7, 1.8, d)) * 0.5 * reveal;
    acc = over(acc, vec4f(scene.ink * lineA, lineA));
  }

  // --- edges: explicit nearest-neighbour links, fading as the mesh folds ---
  if (inHero) {
    let edgeA = (1.0 - smoothstep(0.0, 0.5, scene.unravel)) * 0.5;
    if (edgeA > 0.01) {
      var e = 0.0;
      for (var k = 0u; k < EDGE_COUNT; k++) {
        let a = nodeTransform(EDGES[k].x);
        let b = nodeTransform(EDGES[k].y);
        e += (1.0 - smoothstep(0.5, 1.6, segDist(px, a.screen, b.screen))) * min(a.alpha, b.alpha);
      }
      let lineA = min(e, 1.0) * edgeA;
      acc = over(acc, vec4f(scene.ink * lineA, lineA));
    }
  }

  // --- nodes: #002DA5 dots; central white hub with slate outline + lime halo ---
  for (var i = 0u; i < NODE_COUNT; i++) {
    let ns = nodeTransform(i);
    let d = length(px - ns.screen);
    var col = scene.nodeColor;
    var a = ns.alpha;
    if (i == 0u) {
      let halo = (1.0 - smoothstep(ns.size * 1.0, ns.size * 3.0, d)) * 0.16;
      acc = over(acc, vec4f(scene.lime * halo, halo));
      let ringA =
        smoothstep(ns.size * 0.95, ns.size * 1.15, d) *
        (1.0 - smoothstep(ns.size * 1.35, ns.size * 1.6, d)) *
        0.6 * a;
      acc = over(acc, vec4f(scene.ink * ringA, ringA));
      col = vec3f(1.0, 1.0, 1.0);
    }
    let core = 1.0 - smoothstep(ns.size * 0.6, ns.size, d);
    acc = over(acc, vec4f(col * core * a, core * a));
  }

  // --- river: slate curve stroke + lime tip tracking the flow ---
  if (inRiver) {
    let cy = clamp(px.y, scene.riverTop, scene.riverBottom);
    let phase = (cy - scene.riverTop) / 340.0 * 6.2831 + scene.time * 0.2 * scene.motion;
    let slope = scene.amp * (6.2831 / 340.0) * cos(phase);
    let dist = abs(px.x - curveX(cy)) / sqrt(1.0 + slope * slope);
    let endFade =
      smoothstep(scene.riverTop - 60.0, scene.riverTop + 40.0, px.y) *
      smoothstep(scene.riverBottom + 60.0, scene.riverBottom - 40.0, px.y);
    let lineA = (1.0 - smoothstep(0.6, 2.2, dist)) * riverBase * 0.5 * endFade;
    acc = over(acc, vec4f(scene.ink * lineA, lineA));

    let tip = vec2f(curveX(scene.tipY), scene.tipY);
    let td = length(px - tip);
    let glow = (1.0 - smoothstep(2.0, 26.0, td)) * riverBase * 0.35;
    acc = over(acc, vec4f(scene.lime * glow, glow));
    let tipCore = (1.0 - smoothstep(1.5, 4.5, td)) * riverBase;
    acc = over(acc, vec4f(scene.lime * tipCore, tipCore));
  }

  return acc;
}
