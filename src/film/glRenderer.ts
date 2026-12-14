import { FRAG_BLUR, FRAG_FILM, FRAG_HIGHLIGHT, VERT } from "./shaders";
import type { FilmUniforms, ViewTransform } from "./pipeline";

type GL = WebGLRenderingContext;

const IDENTITY_LUT = (() => {
  const d = new Uint8Array(256 * 4);
  for (let i = 0; i < 256; i++) d.set([i, i, i, 255], i * 4);
  return d;
})();

interface Program {
  prog: WebGLProgram;
  loc: Record<string, WebGLUniformLocation | null>;
}

interface Target {
  tex: WebGLTexture;
  fbo: WebGLFramebuffer;
  w: number;
  h: number;
}

export type FrameSource = TexImageSource;

function compile(gl: GL, type: number, src: string) {
  const sh = gl.createShader(type)!;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh);
    gl.deleteShader(sh);
    throw new Error("Shader compile failed: " + log);
  }
  return sh;
}

function link(gl: GL, frag: string, uniforms: string[]): Program {
  const prog = gl.createProgram()!;
  gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VERT));
  gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, frag));
  gl.bindAttribLocation(prog, 0, "a_pos");
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    throw new Error("Program link failed: " + gl.getProgramInfoLog(prog));
  }
  const loc: Program["loc"] = {};
  for (const u of uniforms) loc[u] = gl.getUniformLocation(prog, u);
  return { prog, loc };
}

const FILM_UNIFORMS = [
  "uSrc", "uBlur", "uLut", "uLutAmt", "uCrop", "uMirror", "uRes", "uExposure", "uWB", "uMatrix", "uBright", "uHigh", "uShad",
  "uContrast", "uPivot", "uToe", "uShoulder", "uFade", "uWhite", "uSat", "uBandHue", "uBandWidth", "uBandShift",
  "uBandSat", "uBandLum", "uBandHueB", "uBandWidthB", "uBandShiftB", "uBandSatB", "uBandLumB", "uSatEnds", "uShadowTint", "uHighTint", "uGrain", "uGrainPx", "uVignette", "uHalation", "uHalColor",
  "uBloom", "uLeak", "uLeakPos", "uLeakA", "uLeakB", "uSeed", "uTime",
];

/** True if this browser can run the WebGL film pipeline. */
export function webglAvailable(): boolean {
  try {
    const c = document.createElement("canvas");
    return !!c.getContext("webgl");
  } catch {
    return false;
  }
}

/**
 * Multi-pass WebGL film renderer.
 *  1. highlight extraction to a small buffer
 *  2. separable gaussian blur (x2) for bloom + halation
 *  3. full development shader to the canvas
 */
export class FilmGL {
  readonly canvas: HTMLCanvasElement;
  private gl: GL;
  private film!: Program;
  private hl!: Program;
  private blur!: Program;
  private srcTex!: WebGLTexture;
  private quad!: WebGLBuffer;
  private lutTex!: WebGLTexture;
  private lutRef: Uint8Array | null = null;
  private a?: Target;
  private b?: Target;
  readonly maxSize: number;
  lost = false;

  constructor(canvas: HTMLCanvasElement, opts: { preserve?: boolean } = {}) {
    this.canvas = canvas;
    const gl = canvas.getContext("webgl", {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: !!opts.preserve,
      powerPreference: "high-performance",
    }) as GL | null;
    if (!gl) throw new Error("WebGL is not available");
    this.gl = gl;
    const dims = gl.getParameter(gl.MAX_VIEWPORT_DIMS) as Int32Array;
    this.maxSize = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE) as number, dims[0], dims[1], 4096);
    canvas.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      this.lost = true;
    });
    canvas.addEventListener("webglcontextrestored", () => {
      this.init();
      this.lost = false;
    });
    this.init();
  }

  private init() {
    const gl = this.gl;
    this.film = link(gl, FRAG_FILM, FILM_UNIFORMS);
    this.hl = link(gl, FRAG_HIGHLIGHT, ["uSrc", "uCrop", "uMirror", "uExposure", "uWB"]);
    this.blur = link(gl, FRAG_BLUR, ["uTex", "uDir"]);
    this.quad = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.srcTex = this.makeTex();
    this.lutTex = this.makeTex();
    this.lutRef = null;
    this.uploadLut(IDENTITY_LUT);
    this.a = undefined;
    this.b = undefined;
  }

  private makeTex() {
    const gl = this.gl;
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  private uploadLut(data: Uint8Array) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.lutTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
  }

  private target(old: Target | undefined, w: number, h: number): Target {
    const gl = this.gl;
    if (old && old.w === w && old.h === h) return old;
    if (old) {
      gl.deleteTexture(old.tex);
      gl.deleteFramebuffer(old.fbo);
    }
    const tex = this.makeTex();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { tex, fbo, w, h };
  }

  /** Upload a new frame (video element, image bitmap, canvas...). */
  upload(source: FrameSource) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  }

  /** Render the most recently uploaded frame into the canvas at width x height. */
  draw(u: FilmUniforms, view: ViewTransform, width: number, height: number, time = 0) {
    if (this.lost) return;
    const gl = this.gl;
    if (this.canvas.width !== width) this.canvas.width = width;
    if (this.canvas.height !== height) this.canvas.height = height;

    const z = Math.max(1, view.zoom);
    const crop: [number, number, number, number] = [0.5 - 0.5 / z, 0.5 - 0.5 / z, 1 / z, 1 / z];
    const mirror = view.mirror ? 1 : 0;

    // Small glow buffers: ~1/6 of output, capped for speed.
    const scale = Math.min(1, 320 / Math.max(width, height));
    const sw = Math.max(16, Math.round(width * scale));
    const sh = Math.max(16, Math.round(height * scale));
    this.a = this.target(this.a, sw, sh);
    this.b = this.target(this.b, sw, sh);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    // Pass 1: highlights
    gl.useProgram(this.hl.prog);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.a.fbo);
    gl.viewport(0, 0, sw, sh);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
    gl.uniform1i(this.hl.loc.uSrc, 0);
    gl.uniform4fv(this.hl.loc.uCrop, crop);
    gl.uniform1f(this.hl.loc.uMirror, mirror);
    gl.uniform1f(this.hl.loc.uExposure, u.exposure);
    gl.uniform3fv(this.hl.loc.uWB, u.wbGain);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // Pass 2/3: blur twice (wider glow)
    gl.useProgram(this.blur.prog);
    gl.uniform1i(this.blur.loc.uTex, 0);
    const spreads = [1.6, 3.2];
    for (const s of spreads) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.b.fbo);
      gl.bindTexture(gl.TEXTURE_2D, this.a.tex);
      gl.uniform2f(this.blur.loc.uDir, s / sw, 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.a.fbo);
      gl.bindTexture(gl.TEXTURE_2D, this.b.tex);
      gl.uniform2f(this.blur.loc.uDir, 0, s / sh);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    // Pass 4: development
    const L = this.film.loc;
    gl.useProgram(this.film.prog);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
    gl.uniform1i(L.uSrc, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.a.tex);
    gl.uniform1i(L.uBlur, 1);
    gl.activeTexture(gl.TEXTURE2);
    if (u.lut) {
      if (this.lutRef !== u.lut) {
        this.uploadLut(u.lut);
        this.lutRef = u.lut;
      } else gl.bindTexture(gl.TEXTURE_2D, this.lutTex);
    } else {
      if (this.lutRef !== null) {
        this.uploadLut(IDENTITY_LUT);
        this.lutRef = null;
      } else gl.bindTexture(gl.TEXTURE_2D, this.lutTex);
    }
    gl.uniform1i(L.uLut, 2);
    gl.uniform1f(L.uLutAmt, u.lut ? 1 : 0);
    gl.activeTexture(gl.TEXTURE0);

    const m = u.matrix; // row-major -> column-major for GLSL
    const colMajor = [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
    const short = Math.min(width, height);

    gl.uniform4fv(L.uCrop, crop);
    gl.uniform1f(L.uMirror, mirror);
    gl.uniform2f(L.uRes, width, height);
    gl.uniform1f(L.uExposure, u.exposure);
    gl.uniform3fv(L.uWB, u.wbGain);
    gl.uniformMatrix3fv(L.uMatrix, false, colMajor);
    gl.uniform1f(L.uBright, u.brightness);
    gl.uniform1f(L.uHigh, u.highlights);
    gl.uniform1f(L.uShad, u.shadows);
    gl.uniform1f(L.uContrast, u.contrast);
    gl.uniform1f(L.uPivot, u.pivot);
    gl.uniform1f(L.uToe, u.toe);
    gl.uniform1f(L.uShoulder, u.shoulder);
    gl.uniform1f(L.uFade, u.fade);
    gl.uniform1f(L.uWhite, u.white);
    gl.uniform1f(L.uSat, u.saturation);
    gl.uniform3fv(L.uBandHue, u.bandHue.slice(0, 3));
    gl.uniform3fv(L.uBandWidth, u.bandWidth.slice(0, 3));
    gl.uniform3fv(L.uBandShift, u.bandShift.slice(0, 3));
    gl.uniform3fv(L.uBandSat, u.bandSat.slice(0, 3));
    gl.uniform3fv(L.uBandLum, u.bandLum.slice(0, 3));
    gl.uniform3fv(L.uBandHueB, u.bandHue.slice(3, 6));
    gl.uniform3fv(L.uBandWidthB, u.bandWidth.slice(3, 6));
    gl.uniform3fv(L.uBandShiftB, u.bandShift.slice(3, 6));
    gl.uniform3fv(L.uBandSatB, u.bandSat.slice(3, 6));
    gl.uniform3fv(L.uBandLumB, u.bandLum.slice(3, 6));
    gl.uniform2fv(L.uSatEnds, u.satEnds);
    gl.uniform3fv(L.uShadowTint, u.shadowTint);
    gl.uniform3fv(L.uHighTint, u.highlightTint);
    gl.uniform1f(L.uGrain, u.grain);
    gl.uniform1f(L.uGrainPx, grainPixels(u.grainSize, short));
    gl.uniform1f(L.uVignette, u.vignette);
    gl.uniform1f(L.uHalation, u.halation);
    gl.uniform3fv(L.uHalColor, u.halationColor);
    gl.uniform1f(L.uBloom, u.bloom);
    gl.uniform1f(L.uLeak, u.leak);
    gl.uniform2fv(L.uLeakPos, u.leakPos);
    gl.uniform3fv(L.uLeakA, u.leakColorA);
    gl.uniform3fv(L.uLeakB, u.leakColorB);
    gl.uniform1f(L.uSeed, u.seed);
    gl.uniform1f(L.uTime, time);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  render(source: FrameSource, u: FilmUniforms, view: ViewTransform, width: number, height: number, time = 0) {
    this.upload(source);
    this.draw(u, view, width, height, time);
  }

  dispose() {
    const ext = this.gl.getExtension("WEBGL_lose_context");
    ext?.loseContext();
  }
}

/** Grain clump size in pixels for a given output short side. */
export function grainPixels(grainSize: number, shortSide: number) {
  return Math.max(1, grainSize * Math.max(0.8, shortSide / 1400));
}
