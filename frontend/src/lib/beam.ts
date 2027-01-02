// The light of the projector: it leaves the lens as streaks of the picture's own colours, passes through smoke and
// dust, and becomes the picture. Drawn on the graphics card, because every pixel changes in every frame.

const VERTEX = `#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4. - 1., 0, 1); }`

const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 size, lens, pointer, shapes;
uniform float scale, top, upright, time, mixed, aperture, glow, lit;
uniform sampler2D before, after;
out vec4 color;

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 cell = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(hash(cell), hash(cell + vec2(1, 0)), f.x), mix(hash(cell + vec2(0, 1)), hash(cell + 1.), f.x), f.y);
}
float smoke(vec2 p) { return noise(p) * .55 + noise(p * 2.1 + 7.) * .3 + noise(p * 4.3 + 3.) * .15; }

// The picture keeps its shape and fills the area, whatever that measures.
vec2 fill(vec2 uv, float picture, float area) {
  uv -= vec2(.5, .42);
  if (area > picture) uv.y *= picture / area; else uv.x *= area / picture;
  return uv + vec2(.5, .42);
}
vec3 film(vec2 uv, float area, float blur) {
  // Changing films makes the picture slip, like a frame that misses its sprocket.
  float slip = mixed * (1. - mixed) * 4.;
  vec2 moved = uv + vec2(0, slip * .06 * sin(time * 60.));
  return mix(textureLod(before, fill(moved, shapes.x, area), blur).rgb, textureLod(after, fill(moved, shapes.y, area), blur).rgb, smoothstep(.3, .7, mixed));
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, size.y * scale - gl_FragCoord.y) / scale;
  bool up = upright > .5;
  float along = up ? lens.y - p.y : p.x - lens.x;
  float across = up ? p.x - lens.x : p.y - lens.y;
  float reach = up ? lens.y - top : size.x - lens.x;
  float end = up ? size.x * .58 : (across < 0. ? lens.y - top : size.y - lens.y) * 1.02;
  float start = up ? 24. : 20.;
  float d = along / reach;
  float width = mix(start, end, max(d, 0.)) * mix(.12, 1., aperture);
  float v = across / width;
  float inside = step(0., along);

  // Where the light has become a picture. The far side of the screen is further away, so it looks smaller.
  float far = up ? .1 : .16;
  float t = clamp((d - far) / (1. - far), 0., 1.);
  float near = mix(start, end, far);
  float u = mix(t, (1. / near - 1. / mix(near, end, t)) / (1. / near - 1. / end), .45);
  float area = up ? end * 1.5 / (reach * (1. - far)) : reach * (1. - far) / (size.y * .72);
  vec2 uv = up ? vec2(v * .5 + .5, 1. - t) : vec2(u, v * .5 + .5);

  vec3 streak = vec3(0);
  float shimmer = (noise(vec2(v * 26., time * .9)) - .5) * .05;
  for (int i = 0; i < 8; i++) {
    float s = (float(i) + .5) / 8.;
    vec2 at = up ? vec2(v * .5 + .5 + shimmer, s) : vec2(s, v * .5 + .5 + shimmer);
    streak += film(at, area, 2.5);
  }
  streak /= 8.;
  float grey = dot(streak, vec3(.3, .6, .1));
  streak = max(mix(vec3(grey), streak, 1.9), 0.) * 1.25 + .05;
  // A projector without a film just gives warm light.
  streak = mix(vec3(.62, .55, .45), streak, lit);
  streak *= .7 + .6 * noise(vec2(v * 42., time * .35));

  vec2 near2 = p - pointer;
  vec2 drift = p + near2 * exp(-dot(near2, near2) / 14000.) * .6;
  float haze = smoke(drift * .0065 + (up ? vec2(time * .03, time * .12) : vec2(-time * .12, time * .03)));

  float sharp = up ? smoothstep(.06, .4, d) : smoothstep(.1, .52, d);
  sharp *= lit;
  float edge = 1. - smoothstep(.985 - .1 * (1. - d), 1., abs(v));
  float soft = 1. - smoothstep(.6, 1.12, abs(v));
  float flicker = .97 + .03 * sin(time * 47.) * sin(time * 31.);

  vec3 picture = film(uv, area, 0.) * (.92 + .16 * haze) * flicker * mix(.15, 1.08, aperture);
  vec3 light = streak * (.3 + 1.9 * exp(-max(d, 0.) * 3.6)) * (.45 + 1.1 * haze) * soft * flicker;
  vec3 result = picture * sharp * edge * inside + light * (1. - sharp * .86) * inside * (.6 + .4 * aperture);

  // Dust, only visible where the light hits it.
  for (int layer = 0; layer < 3; layer++) {
    float cell = 46. + 34. * float(layer);
    vec2 q = drift + vec2(time * (7. + 5. * float(layer)), sin(time * .3 + float(layer) * 2.) * 16. - time * 4.);
    vec2 id = floor(q / cell);
    float seed = hash(id + float(layer) * 17.);
    vec2 centre = (id + .2 + .6 * vec2(seed, hash(id + 9.))) * cell;
    float mote = smoothstep(1.1 + seed * 1.5, 0., length(q - centre)) * step(.45, seed);
    result += mote * (streak + .35) * soft * inside * (.35 + .65 * sin(time * (.6 + seed) + seed * 40.)) * (1.2 - .6 * d);
  }

  // What the picture throws back into the room, and the hot spot in the lens.
  vec3 room = film(vec2(.5), area, 7.) * lit;
  float gap = max(abs(across) - width, 0.);
  result += room * exp(-gap / (up ? 90. : 190.)) * (1. - edge) * smoothstep(-.1, .8, d) * .3 * aperture;
  float hot = length((p - lens) * (up ? vec2(1, 1.3) : vec2(1.3, 1)));
  result += (streak + .8) * exp(-hot / (26. + 22. * glow)) * (.8 + glow);

  // On a phone the picture runs on behind the name of the site, which must stay readable.
  if (up) result *= .3 + .7 * smoothstep(20., 110., p.y);
  float cover = sharp * edge * inside;
  color = vec4(min(result, 1.), cover);
}`

export interface Beam {
  /** Changes the film. The first one appears as the lamp warms up. */
  show(image: HTMLImageElement): void
  /** How far the shutter is open, from 0 to 1. */
  aperture: number
  /** How hard the lamp works, from 0 to 1. */
  glow: number
  pointer: [number, number]
  stop(): void
}

/** Starts the light on a canvas. Gives nothing when there is no graphics card to draw it fast enough. `still` draws one calm frame at a time. */
export function startBeam(canvas: HTMLCanvasElement, lensOf: () => { x: number; y: number; top: number; upright: boolean }, still: boolean): Beam | undefined {
  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: 'low-power', failIfMajorPerformanceCaveat: true })
  if (!gl) return undefined
  const program = gl.createProgram()
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type)!
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return undefined
  gl.useProgram(program)
  const at = (name: string) => gl.getUniformLocation(program, name)
  const uniforms = {
    size: at('size'), lens: at('lens'), pointer: at('pointer'), shapes: at('shapes'), scale: at('scale'), top: at('top'),
    upright: at('upright'), time: at('time'), mixed: at('mixed'), aperture: at('aperture'), glow: at('glow'), lit: at('lit'),
  }
  gl.uniform1i(at('before'), 0)
  gl.uniform1i(at('after'), 1)

  const textures = [0, 1].map((unit) => {
    const texture = gl.createTexture()
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]))
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.generateMipmap(gl.TEXTURE_2D)
    return texture
  })
  let shapes: [number, number] = [1.78, 1.78]
  let changedAt = -10
  let litAt: number | undefined
  let seen = { aperture: 0, glow: 0 }
  let frame = 0
  let last = 0
  let quality = 1
  let slow = 0

  const beam: Beam = {
    aperture: 1,
    glow: 0,
    pointer: [-999, -999],
    show(image) {
      textures.reverse()
      shapes = [shapes[1], image.naturalWidth / image.naturalHeight]
      textures.forEach((texture, unit) => {
        gl.activeTexture(gl.TEXTURE0 + unit)
        gl.bindTexture(gl.TEXTURE_2D, texture)
      })
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image)
      gl.generateMipmap(gl.TEXTURE_2D)
      const now = performance.now() / 1000
      if (litAt === undefined) litAt = now
      else changedAt = now
      if (still) requestAnimationFrame(draw)
    },
    stop() {
      cancelAnimationFrame(frame)
      resized.disconnect()
    },
  }

  function draw(now: number) {
    if (!gl) return
    const time = now / 1000
    // A graphics card that cannot keep up gets fewer pixels to draw.
    slow = Math.max(0, slow + (time - last > 0.03 ? 1 : -1))
    if (slow > 45 && quality > 0.4) [quality, slow] = [quality * 0.7, 0]
    const step = still ? 1 : 1 - Math.exp(-Math.min(time - last, 0.1) * 5)
    last = time
    seen = { aperture: seen.aperture + (beam.aperture - seen.aperture) * step, glow: seen.glow + (beam.glow - seen.glow) * step }
    const { clientWidth: width, clientHeight: height } = canvas
    // Sharp enough for a photo, without asking a phone for nine times the work.
    const scale = Math.min(window.devicePixelRatio, 1.5) * quality
    if (canvas.width !== Math.round(width * scale) || canvas.height !== Math.round(height * scale)) {
      canvas.width = Math.round(width * scale)
      canvas.height = Math.round(height * scale)
      gl.viewport(0, 0, canvas.width, canvas.height)
    }
    const lens = lensOf()
    gl.uniform2f(uniforms.size, width, height)
    gl.uniform2f(uniforms.lens, lens.x, lens.y)
    gl.uniform2f(uniforms.pointer, ...beam.pointer)
    gl.uniform2f(uniforms.shapes, ...shapes)
    gl.uniform1f(uniforms.scale, scale)
    gl.uniform1f(uniforms.top, lens.top)
    gl.uniform1f(uniforms.upright, lens.upright ? 1 : 0)
    gl.uniform1f(uniforms.time, still ? 12 : time % 1000)
    gl.uniform1f(uniforms.mixed, still ? 1 : Math.min((time - changedAt) / 0.9, 1))
    gl.uniform1f(uniforms.lit, litAt === undefined ? 0 : still ? 1 : Math.min((time - litAt) / 1.2, 1))
    gl.uniform1f(uniforms.aperture, seen.aperture)
    gl.uniform1f(uniforms.glow, seen.glow)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    if (!still) frame = requestAnimationFrame(draw)
  }
  const resized = new ResizeObserver(() => {
    if (still) requestAnimationFrame(draw)
  })
  resized.observe(canvas)
  frame = requestAnimationFrame(draw)
  return beam
}
