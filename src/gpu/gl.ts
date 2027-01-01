// WebGL resources belong to one context generation. Dispose even after partial setup.
import { GraphicsUnavailable } from "../capabilities";
export type GL = WebGL2RenderingContext;
export interface Fbo {
  texture: WebGLTexture;
  buffer: WebGLFramebuffer;
  size: number;
  format: number;
}
export class DoubleFbo {
  constructor(
    public read: Fbo,
    public write: Fbo,
  ) {}
  swap() {
    [this.read, this.write] = [this.write, this.read];
  }
}

export class Resources {
  private targets: Fbo[] = [];
  private programs: WebGLProgram[] = [];
  constructor(readonly gl: GL) {
    if (!gl.getExtension("EXT_color_buffer_float"))
      throw new GraphicsUnavailable(
        "Floating-point render targets unavailable",
      );
  }
  program() {
    const program = this.gl.createProgram();
    if (!program) throw new GraphicsUnavailable("Program allocation failed");
    this.programs.push(program);
    return program;
  }
  target(size: number, format: number): Fbo {
    const gl = this.gl;
    const texture = gl.createTexture();
    const buffer = gl.createFramebuffer();
    if (!texture || !buffer) {
      gl.deleteTexture(texture);
      gl.deleteFramebuffer(buffer);
      throw new GraphicsUnavailable("Target allocation failed");
    }
    try {
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texStorage2D(gl.TEXTURE_2D, 1, format, size, size);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
      gl.framebufferTexture2D(
        gl.FRAMEBUFFER,
        gl.COLOR_ATTACHMENT0,
        gl.TEXTURE_2D,
        texture,
        0,
      );
      const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
      if (gl.getError() !== gl.NO_ERROR || status !== gl.FRAMEBUFFER_COMPLETE)
        throw new Error("Incomplete render target");
      gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
      const f = { texture, buffer, size, format };
      this.targets.push(f);
      return f;
    } catch (error) {
      gl.deleteTexture(texture);
      gl.deleteFramebuffer(buffer);
      throw new GraphicsUnavailable(`Framebuffer ${format} at ${size}²`, {
        cause: error,
      });
    }
  }
  pair(n: number, format: number) {
    const first = this.target(n, format);
    try {
      return new DoubleFbo(first, this.target(n, format));
    } catch (error) {
      this.targets.pop();
      this.gl.deleteTexture(first.texture);
      this.gl.deleteFramebuffer(first.buffer);
      throw error;
    }
  }
  dispose() {
    const gl = this.gl;
    gl.useProgram(null);
    for (const f of this.targets) {
      gl.deleteFramebuffer(f.buffer);
      gl.deleteTexture(f.texture);
    }
    for (const p of this.programs) gl.deleteProgram(p);
    this.targets = [];
    this.programs = [];
  }
}

export function read(gl: GL, f: Fbo) {
  const pixels = new Float32Array(4 * f.size * f.size);
  gl.bindFramebuffer(gl.FRAMEBUFFER, f.buffer);
  gl.readPixels(0, 0, f.size, f.size, gl.RGBA, gl.FLOAT, pixels);
  if (gl.getError() !== gl.NO_ERROR || gl.isContextLost())
    throw new GraphicsUnavailable("Float readback failed");
  return pixels;
}
