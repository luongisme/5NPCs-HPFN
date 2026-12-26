import { signedArea, triangulate } from "./geometry"
import { shapeOf, type Item, type Pieces } from "./layout"
import { type Size } from "../../lib/plan"
import { sizeColors } from "./colors"

type Vec = [number, number, number]
export type Camera = { yaw: number; pitch: number; zoom: number }
export type Stack = {
  pieces: Pieces
  items: Item[]
  length: number
  width: number
  /** Số lớp đang vẽ và số lớp của cả bàn. */
  layers: number
  tableLayers: number
  highlight: Size | null
  /** Đổi giá trị này thì đọc lại màu, vì màu theo giao diện sáng hoặc tối. */
  theme: string
}

/** Độ dày vẽ của một lớp, mm. Dày hơn vải thật để nhìn ra từng lớp. */
const ply = 3.5
const vertexShader = `#version 300 es
in vec3 position; in vec3 normal; in vec3 color;
uniform mat4 view; uniform float height;
out vec3 vColor; out vec3 vNormal; out float vHeight;
void main() {
  vHeight = position.z * height; vColor = color; vNormal = normal;
  gl_Position = view * vec4(position.xy, vHeight, 1.);
}`
// Mặt bên được tô bóng theo hướng và kẻ vạch từng lớp, vạch đậm ở mỗi 10 lớp.
const fragmentShader = `#version 300 es
precision highp float;
in vec3 vColor; in vec3 vNormal; in float vHeight;
uniform float flatColor; out vec4 outColor;
float stripe(float step) {
  float q = vHeight / step, w = fwidth(q) * 1.1, d = min(fract(q), 1. - fract(q));
  return (1. - smoothstep(0., w, d)) * clamp(1. - w * 1.6, 0., 1.);
}
void main() {
  vec3 color = vColor;
  if (flatColor < .5 && vNormal.z < .5) {
    color *= .64 + .21 * abs(dot(vNormal.xy, vec2(.35, .94)));
    color *= 1. - .21 * max(stripe(${ply.toFixed(1)}) * .6, stripe(${(ply * 10).toFixed(1)}));
  }
  outColor = vec4(color, 1.);
}`

/** Màu CSS của trang đổi sang số cho WebGL. */
function readColors(canvas: HTMLCanvasElement, sizes: Size[] = []) {
  const read = (color: string): Vec => {
    canvas.style.color = color
    return getComputedStyle(canvas).color.match(/[\d.]+/g)!.slice(0, 3).map(n => Number(n) / 255) as Vec
  }
  return {
    ground: read("var(--bg)"), table: read("var(--table-bed)"), sheet: read("var(--sheet-bg)"), end: read("var(--end-line)"), shadow: read("var(--shadow-edge)"),
    edge: read("var(--grain)"), faded: read("var(--border)"),
    fills: Object.fromEntries(sizes.map(size => [size, read(sizeColors[size].fill)])) as Record<Size, Vec>,
  }
}
type Colors = ReturnType<typeof readColors>
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const up: Vec = [0, 0, 1]
const table = { left: 140, top: 120, right: 220, bottom: 120 }

function build({ pieces, items, length, width, highlight }: Stack, colors: Colors) {
  const ground: number[] = [], cloth: number[] = [], edges: number[] = []
  const push = (target: number[], points: Vec[], normal: Vec, color: Vec) => {
    for (const p of points) target.push(...p, ...normal, ...color)
  }
  const quad = (x0: number, y0: number, x1: number, y1: number, z: number, color: Vec) =>
    push(ground, [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y0, z], [x1, y1, z], [x0, y1, z]], up, color)
  quad(-table.left, -table.top, length + table.right, width + table.bottom, -8, colors.table)
  quad(0, 0, length, width, -3, colors.sheet)
  quad(length, -60, length + 9, width + 60, -2, colors.end)
  for (const item of items) {
    if (!item.placed) continue
    const { size } = pieces.get(item.piece)!, { points } = shapeOf(pieces, item)
    const color = highlight && highlight !== size ? colors.faded : colors.fills[size], side = signedArea(points) > 0 ? 1 : -1
    const triangles = triangulate(points)
    push(ground, triangles.map(i => [points[i][0]+7,points[i][1]+9,-1] as Vec), up, colors.shadow)
    push(cloth, triangles.map(i => [...points[i], 1] as Vec), up, color)
    points.forEach(([ax, ay], i) => {
      const [bx, by] = points[(i + 1) % points.length], l = Math.hypot(bx - ax, by - ay) || 1
      push(cloth, [[ax, ay, 0], [bx, by, 0], [bx, by, 1], [ax, ay, 0], [bx, by, 1], [ax, ay, 1]],
        [side * (by - ay) / l, -side * (bx - ax) / l, 0], color)
      push(edges, [[ax, ay, 1.004], [bx, by, 1.004]], up, colors.edge)
    })
  }
  return { data: new Float32Array([...ground, ...cloth, ...edges]), ground: ground.length / 9, cloth: cloth.length / 9, edges: edges.length / 9 }
}

/** Ma trận nhìn: hướng theo yaw và pitch, lùi vừa đủ để thấy trọn chồng vải. */
export function lookAt({ yaw, pitch, zoom }: Camera, length: number, width: number, height: number, aspect: number) {
  const cp = Math.cos(pitch), sp = Math.sin(pitch)
  const forward: Vec = [-Math.sin(yaw) * cp, Math.cos(yaw) * cp, -sp], right: Vec = [Math.cos(yaw), Math.sin(yaw), 0]
  const top: Vec = [-right[1] * sp, right[0] * sp, cp], center: Vec = [length / 2, width / 2, height / 2]
  const ty = 0.27, tx = ty * aspect
  let distance = 1
  for (const x of [-table.left, length + table.right]) for (const y of [-table.top, width + table.bottom]) for (const z of [0, height]) {
    const q: Vec = [x - center[0], y - center[1], z - center[2]], depth = dot(q, forward)
    distance = Math.max(distance, Math.abs(dot(q, right)) / tx - depth, Math.abs(dot(q, top)) / ty - depth)
  }
  distance = distance * 1.02 / zoom
  const reach = 2 * (length + width) + height, near = Math.max(20, distance - reach), far = distance + reach
  const a = (far + near) / (far - near), b = 2 * far * near / (far - near)
  const columns = [0, 1, 2].flatMap(i => [right[i] / tx, top[i] / ty, forward[i] * a, forward[i]])
  const depth = distance - dot(center, forward)
  return new Float32Array([...columns, -dot(center, right) / tx, -dot(center, top) / ty, depth * a - b, depth])
}

export type Scene = { draw: (stack: Stack, camera: Camera) => void; dispose: () => void }

/** Vẽ chồng vải bằng WebGL2; null nếu trình duyệt không hỗ trợ. */
export function createScene(canvas: HTMLCanvasElement): Scene | null {
  const gl = canvas.getContext("webgl2", { antialias: true })
  if (!gl) return null
  const program = gl.createProgram()
  for (const [type, source] of [[gl.VERTEX_SHADER, vertexShader], [gl.FRAGMENT_SHADER, fragmentShader]] as const) {
    const shader = gl.createShader(type)!
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
  }
  gl.linkProgram(program)
  gl.useProgram(program)
  const buffer = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  ;["position", "normal", "color"].forEach((name, i) => {
    const place = gl.getAttribLocation(program, name)
    gl.enableVertexAttribArray(place)
    gl.vertexAttribPointer(place, 3, gl.FLOAT, false, 36, i * 12)
  })
  gl.enable(gl.DEPTH_TEST)
  const uniform = (name: string) => gl.getUniformLocation(program, name)
  const view = uniform("view"), height = uniform("height"), flatColor = uniform("flatColor")
  let mesh: ReturnType<typeof build> | null = null, built: Partial<Stack> = {}, colors = readColors(canvas)

  return {
    draw(stack, camera) {
      const length = Math.max(stack.length, 600)
      if (built.theme !== stack.theme || built.items !== stack.items) {
        colors = readColors(canvas, [...new Set(stack.items.map(i => stack.pieces.get(i.piece)!.size))])
      }
      if (!mesh || built.theme !== stack.theme || built.items !== stack.items || built.highlight !== stack.highlight || built.width !== stack.width) {
        mesh = build({ ...stack, length }, colors)
        built = stack
        gl.bufferData(gl.ARRAY_BUFFER, mesh.data, gl.DYNAMIC_DRAW)
      }
      const { width: w, height: h } = canvas
      gl.viewport(0, 0, w, h)
      gl.clearColor(...colors.ground, 1)
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
      gl.uniformMatrix4fv(view, false, lookAt(camera, length, stack.width, stack.tableLayers * ply, w / h))
      gl.uniform1f(flatColor, 1)
      gl.uniform1f(height, 1)
      gl.drawArrays(gl.TRIANGLES, 0, mesh.ground)
      gl.uniform1f(height, stack.layers * ply)
      gl.uniform1f(flatColor, 0)
      gl.drawArrays(gl.TRIANGLES, mesh.ground, mesh.cloth)
      gl.uniform1f(flatColor, 1)
      gl.drawArrays(gl.LINES, mesh.ground + mesh.cloth, mesh.edges)
    },
    dispose() {
      gl.deleteBuffer(buffer)
      gl.deleteProgram(program)
      // Trình duyệt chỉ giữ khoảng 16 ngữ cảnh WebGL, nên trả lại ngay khi rời chế độ 3D.
      gl.getExtension("WEBGL_lose_context")?.loseContext()
    },
  }
}
