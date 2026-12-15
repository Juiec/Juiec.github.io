# -*- coding: utf-8 -*-
"""check_shader.py - compile scene.wgsl through real wgpu/Tint, the same
compiler stack the browser uses. Exit 0 = PASS, 1 = FAIL."""
import sys
import wgpu

WGSL = open("src/vgpu/scene.wgsl", encoding="utf-8").read()

# Minimal fullscreen-triangle vertex stage that feeds @location(0) uv,
# matching what the vgpu effect provides at runtime.
VS = """
struct VSOut {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f,
}
@vertex
fn vs_main(@builtin(vertex_index) i: u32) -> VSOut {
  var p = array<vec2f, 3>(vec2f(0.0, 0.0), vec2f(2.0, 0.0), vec2f(0.0, 2.0));
  var o: VSOut;
  o.pos = vec4f(p[i] * 2.0 - 1.0, 0.0, 1.0);
  o.uv = p[i];
  return o;
}
"""

def main():
    adapter = wgpu.gpu.request_adapter_sync(power_preference="high-performance")
    device = adapter.request_device_sync()
    try:
        vs = device.create_shader_module(code=VS, label="vs")
        scene_mod = device.create_shader_module(code=WGSL, label="scene")
        device.create_render_pipeline(
            label="scene.pipeline",
            layout=wgpu.AutoLayoutMode.auto,
            vertex={"module": vs, "entry_point": "vs_main"},
            fragment={"module": scene_mod, "entry_point": "fs_main", "targets": [{"format": wgpu.TextureFormat.b8g8r8a8unorm}]},
            primitive={"topology": "triangle-list"},
        )
    except Exception as err:
        print("FAIL: pipeline compilation failed")
        print(str(err)[:4000])
        return 1
    print("PASS: scene.wgsl compiles and links into a render pipeline")
    return 0

sys.exit(main())
