import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react"
import { data, num, type Pose } from "./data.ts"
import { efficiency, longest, looseStart, moveTo, overlapping, usedLength } from "./puzzle.ts"

const { toy } = data
/** Duration of the glide to a new layout (ms). */
export const GLIDE = 1100
const KEYS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }

/** State and input handling of the hand-placing puzzle. It draws nothing. */
export function usePuzzle() {
  const [poses, setPoses] = useState(looseStart)
  const [selected, setSelected] = useState(-1)
  const [gliding, setGliding] = useState(false)
  const [solved, setSolved] = useState(false)
  const svg = useRef<SVGSVGElement>(null)
  const grab = useRef<[number, number] | null>(null)
  const hits = useMemo(() => (gliding ? new Set<number>() : overlapping(poses)), [poses, gliding])
  const length = usedLength(poses)

  const change = (i: number, next: (pose: Pose) => Pose) => {
    setSolved(false)
    setPoses((all) => all.map((p, k) => (k === i ? next(p) : p)))
  }
  const turn = (i: number) => change(i, ([s, x, y, t]) => [s, x, y, t ? 0 : 1])
  const glideTo = (next: Pose[], done: boolean) => {
    setGliding(true)
    setSelected(-1)
    setPoses(next)
    setSolved(done)
    setTimeout(() => setGliding(false), GLIDE)
  }
  const at = (e: PointerEvent) => {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.current!.getScreenCTM()!.inverse())
    return [p.x, toy.W - p.y]
  }
  const down = (e: PointerEvent<SVGGElement>, i: number) => {
    if (gliding) return
    const [x, y] = at(e)
    grab.current = [x - poses[i][1], y - poses[i][2]]
    svg.current!.setPointerCapture(e.pointerId)
    setSelected(i)
  }
  const drag = (e: PointerEvent) => {
    if (!grab.current) return
    const [x, y] = at(e)
    const [dx, dy] = grab.current
    change(selected, (p) => moveTo(p, x - dx, y - dy))
  }
  const drop = () => {
    grab.current = null
  }
  const key = (e: KeyboardEvent, i: number) => {
    if (gliding || e.ctrlKey || e.metaKey) return
    const step = KEYS[e.key]
    if (step) {
      const n = e.shiftKey ? 50 : 5
      change(i, (p) => moveTo(p, p[1] + step[0] * n, p[2] + step[1] * n))
    } else if (e.key.toLowerCase() === "r") turn(i)
    else return
    e.preventDefault()
  }

  const message = gliding
    ? "Đang dời các mảnh…"
    : solved
      ? `HPFN dùng ${num(toy.L)} mm, sát chiều dài của mảnh dài nhất (${num(longest)} mm). Bốn thân quần nằm xen đầu đuôi nên vừa một khổ vải.`
      : hits.size
        ? "Các mảnh màu cam đang đè lên nhau. Dời ra thì sơ đồ mới cắt được."
        : length <= toy.L + 5
          ? "Bạn đã xếp ngắn ngang HPFN."
          : selected < 0
            ? "Kéo một mảnh để bắt đầu. Gợi ý: xoay ngược một thân quần rồi đặt sát thân bên cạnh."
            : `Còn dài hơn HPFN ${num(length - toy.L)} mm.`
  return {
    poses,
    selected,
    hits,
    gliding,
    length,
    /** null while pieces overlap */
    efficiency: hits.size ? null : efficiency(poses),
    message,
    turnSelected: () => turn(selected),
    solve: () => glideTo(toy.p, true),
    reset: () => glideTo(looseStart(), false),
    svgProps: { ref: svg, onPointerMove: drag, onPointerUp: drop, onPointerCancel: drop },
    pieceProps: (i: number) => ({
      tabIndex: 0,
      role: "button",
      "data-piece": i,
      "aria-label": `Mảnh ${toy.s[poses[i][0]][5]}`,
      onPointerDown: (e: PointerEvent<SVGGElement>) => down(e, i),
      onDoubleClick: () => turn(i),
      onFocus: () => !gliding && setSelected(i),
      onKeyDown: (e: KeyboardEvent) => key(e, i),
    }),
  }
}
