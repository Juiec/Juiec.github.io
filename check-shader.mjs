// check-shader.mjs — compile scene.wgsl with the same compiler the app uses.
import { readFileSync } from "node:fs"
import { compile } from "@vgpu/wgsl"

const wgsl = readFileSync(new URL("./src/vgpu/scene.wgsl", import.meta.url), "utf8")
try {
  compile(wgsl)
  console.log("PASS: scene.wgsl compiles")
} catch (err) {
  console.error("FAIL: scene.wgsl does not compile\n" + (err?.message ?? err))
  process.exit(1)
}
