/**
 * Fire Sharker v0.3 — Silent WebGL2 Capability & Shader Pre-Validation Probe.
 *
 * Compiles and links custom GLSL ES 3.00 shaders directly against the active WebGL2
 * context BEFORE attaching any PixiJS Filter, checking `COMPILE_STATUS` & `LINK_STATUS`
 * silently (zero `console.error` / `console.warn`) and unconditionally deleting temporary
 * shader and program handles in `finally`. On any failure, `PixiRenderer` falls back to
 * `'retro'` (`shaderFallback = true`) cleanly.
 */

const VERSION_300_RE = /^[ \t]*#[ \t]*version[ \t]+300[ \t]+es[ \t]*\r?\n?/m;
const PRECISION_RE = /\bprecision\s+(?:highp|mediump|lowp)\s+float\s*;/;

/** Minimal structural WebGL2 interface so headless Vitest can exercise `probeGlProgram` cleanly. */
export interface GlProbeContext {
  readonly VERTEX_SHADER: number;
  readonly FRAGMENT_SHADER: number;
  readonly COMPILE_STATUS: number;
  readonly LINK_STATUS: number;
  createShader(type: number): WebGLShader | null;
  shaderSource(shader: WebGLShader, source: string): void;
  compileShader(shader: WebGLShader): void;
  getShaderParameter(shader: WebGLShader, pname: number): unknown;
  deleteShader(shader: WebGLShader | null): void;
  createProgram(): WebGLProgram | null;
  attachShader(program: WebGLProgram, shader: WebGLShader): void;
  linkProgram(program: WebGLProgram): void;
  getProgramParameter(program: WebGLProgram, pname: number): unknown;
  deleteProgram(program: WebGLProgram | null): void;
}

/**
 * True when `gl` is a genuine WebGL2 context (with duck-type fallback for mocks / cross-realm contexts).
 */
export function isWebGL2Context(gl: unknown): gl is WebGL2RenderingContext {
  if (!gl || typeof gl !== 'object') return false;
  if (typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext) {
    return true;
  }
  const c = gl as Partial<WebGL2RenderingContext>;
  return (
    typeof c.createShader === 'function' &&
    typeof c.shaderSource === 'function' &&
    typeof c.compileShader === 'function' &&
    typeof c.getShaderParameter === 'function' &&
    typeof c.createProgram === 'function' &&
    typeof c.attachShader === 'function' &&
    typeof c.linkProgram === 'function' &&
    typeof c.getProgramParameter === 'function' &&
    typeof c.deleteShader === 'function' &&
    typeof c.deleteProgram === 'function' &&
    (typeof c.createVertexArray === 'function' || typeof c.MAX_3D_TEXTURE_SIZE === 'number')
  );
}

/**
 * Normalize GLSL ES 3.00 source to match PixiJS v8's `GlProgram` preprocessing:
 * `#version 300 es` on line 1, followed by `precision highp float;` if not already declared.
 */
export function prepareGlsl300(source: string): string {
  const stripped = source.replace(VERSION_300_RE, '').trimStart();
  const withPrecision = PRECISION_RE.test(stripped) ? stripped : `precision highp float;\n${stripped}`;
  return `#version 300 es\n${withPrecision}`;
}

/**
 * Silently compile and link a temporary WebGL2 program to verify driver support.
 * Never logs errors or warnings; always deletes temporary shaders and program handles.
 */
export function probeGlProgram(
  gl: WebGLRenderingContext | WebGL2RenderingContext | GlProbeContext | null | undefined,
  vertexSource: string,
  fragmentSource: string,
): boolean {
  if (!gl) return false;
  let vertShader: WebGLShader | null = null;
  let fragShader: WebGLShader | null = null;
  let program: WebGLProgram | null = null;
  try {
    vertShader = gl.createShader(gl.VERTEX_SHADER);
    fragShader = gl.createShader(gl.FRAGMENT_SHADER);
    if (!vertShader || !fragShader) return false;

    gl.shaderSource(vertShader, prepareGlsl300(vertexSource));
    gl.compileShader(vertShader);
    if (!gl.getShaderParameter(vertShader, gl.COMPILE_STATUS)) return false;

    gl.shaderSource(fragShader, prepareGlsl300(fragmentSource));
    gl.compileShader(fragShader);
    if (!gl.getShaderParameter(fragShader, gl.COMPILE_STATUS)) return false;

    program = gl.createProgram();
    if (!program) return false;

    gl.attachShader(program, vertShader);
    gl.attachShader(program, fragShader);
    gl.linkProgram(program);
    return Boolean(gl.getProgramParameter(program, gl.LINK_STATUS));
  } catch {
    return false;
  } finally {
    try {
      if (program) gl.deleteProgram(program);
    } catch {
      // ignore cleanup faults
    }
    try {
      if (vertShader) gl.deleteShader(vertShader);
    } catch {
      // ignore cleanup faults
    }
    try {
      if (fragShader) gl.deleteShader(fragShader);
    } catch {
      // ignore cleanup faults
    }
  }
}
