// Compile each shader once per generation and cache uniform locations.
import type { Fbo, Resources } from "./gl";
import base from "./shaders/base.vert?raw";
import common from "./shaders/common.glsl?raw";

export function link(
  resources: Resources,
  name: string,
  vertex: string,
  fragment: string,
  feedback?: string,
) {
  const gl = resources.gl;
  const handle = resources.program();
  for (const [type, code] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) throw new Error(`${name} shader allocation failed`);
    try {
      gl.shaderSource(shader, code);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
        throw new Error(`${name} compile: ${gl.getShaderInfoLog(shader)}`);
      gl.attachShader(handle, shader);
    } finally {
      gl.deleteShader(shader);
    }
  }
  if (feedback)
    gl.transformFeedbackVaryings(handle, [feedback], gl.INTERLEAVED_ATTRIBS);
  gl.linkProgram(handle);
  if (!gl.getProgramParameter(handle, gl.LINK_STATUS))
    throw new Error(`${name} link: ${gl.getProgramInfoLog(handle)}`);
  return handle;
}
export function program(resources: Resources, name: string, fragment: string) {
  const gl = resources.gl;
  const handle = link(resources, name, base, `${common}\n${fragment}`);
  const locations = new Map<string, WebGLUniformLocation | null>();
  function uniform(key: string) {
    if (!locations.has(key))
      locations.set(key, gl.getUniformLocation(handle, key));
    return locations.get(key) ?? null;
  }
  return (
    out: Fbo | null,
    source: Fbo,
    auxiliary?: Fbo,
    params: Record<string, number | boolean | number[]> = {},
  ) => {
    if (
      out &&
      (out.texture === source.texture || out.texture === auxiliary?.texture)
    )
      throw new Error(`${name} texture feedback`);
    gl.useProgram(handle);
    gl.bindFramebuffer(gl.FRAMEBUFFER, out?.buffer ?? null);
    gl.viewport(
      0,
      0,
      out?.size ?? gl.drawingBufferWidth,
      out?.size ?? gl.drawingBufferHeight,
    );
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, source.texture);
    gl.uniform1i(uniform("source"), 0);
    if (auxiliary) {
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, auxiliary.texture);
      gl.uniform1i(uniform("auxiliary"), 1);
    }
    for (const [key, value] of Object.entries(params)) {
      if (typeof value === "boolean") gl.uniform1i(uniform(key), Number(value));
      else if (typeof value === "number") gl.uniform1f(uniform(key), value);
      else gl.uniform4fv(uniform(key), value);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
}
