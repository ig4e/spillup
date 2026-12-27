import { NO_CARD, type Shader } from "./glass-programs";

/**
 * Compiles shaders where nobody waits. The browser keeps what it compiled, so the page gets the same ones at once.
 * One at a time: each can take a graphics driver seconds.
 */
const gl = new OffscreenCanvas(1, 1).getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false });
const beside = gl?.getExtension("KHR_parallel_shader_compile");
const LOOK_EVERY = 15;

function start({ vertex, fragment }: Shader) {
  if (!gl) return null;
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.bindAttribLocation(program, 0, "a");
  gl.linkProgram(program);
  gl.flush();
  return program;
}

async function compiled(program: WebGLProgram) {
  while (beside && !gl!.getProgramParameter(program, beside.COMPLETION_STATUS_KHR)) await new Promise(r => setTimeout(r, LOOK_EVERY));
  // Asking for the result is what has the browser keep it.
  gl!.getProgramParameter(program, gl!.LINK_STATUS);
}

/** Without a graphics card the browser draws on the processor, where glass is too slow to be worth it. */
function drawnBySoftware() {
  const name = gl?.getExtension("WEBGL_debug_renderer_info");
  return !gl || /swiftshader|llvmpipe|softpipe|basic render/i.test(String(gl.getParameter(name ? name.UNMASKED_RENDERER_WEBGL : gl.RENDERER)));
}

self.onmessage = async (e: MessageEvent<Shader[]>) => {
  if (drawnBySoftware()) { self.postMessage(NO_CARD); return; }
  for (const [i, shader] of e.data.entries()) {
    const program = start(shader);
    if (!program) break;
    await compiled(program);
    self.postMessage((i + 1) / e.data.length);
  }
  self.postMessage(1);
};
