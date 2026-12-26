import { useEffect, useMemo, useState } from "react"
import { SIZES, num, type Frame, type Mode } from "./data.ts"
import { buildReplay, job, PIECES } from "./replay.ts"

export const STEPS = [
  {
    name: "Nhận đơn",
    text: "Đọc đơn hàng và kiểm dữ liệu ngay từ đầu. File có tọa độ hỏng, mảnh không có diện tích, hai mục trùng tên cùng cỡ, hoặc cỡ cần xếp mà không có mảnh nào sẽ bị từ chối.",
    input: "Khổ vải, số lượng từng cỡ, đường biên từng mảnh",
    output: `${num(PIECES)} mảnh của ${num(SIZES.length)} bộ ${SIZES.join(", ")}`,
  },
  {
    name: "Gán chiều",
    text: "Vải có chiều sợi nên mảnh chỉ được nằm 0° hoặc 180°, không được lật.",
    input: `${num(PIECES)} mảnh và luật xoay do người dùng chọn`,
    output: "Các góc được phép của từng mảnh",
  },
  {
    name: "Đặt lần đầu",
    text: "Mảnh lớn vào trước. Mỗi mảnh thử khoảng 1.000 vị trí và nhận chỗ trống gần đầu vải nhất.",
    input: "Các mảnh, xếp từ lớn tới nhỏ",
    output: "Sơ đồ hợp lệ đầu tiên, còn dài",
  },
  {
    name: "Dò",
    text: "Rút vải ngắn đi 0,1% cho vài mảnh chồng lên nhau, rồi dời chúng tới khi hết chồng. Bước này lặp suốt 80% thời gian chạy. Khi kẹt, HPFN đổi chỗ hai mảnh lớn rồi gỡ lại.",
    input: "Sơ đồ tốt nhất hiện có",
    output: "Sơ đồ ngắn hơn sau mỗi lần gỡ xong",
  },
  {
    name: "Ép",
    text: "Dùng phần thời gian còn lại để rút từng đoạn rất nhỏ. Lần nào không gỡ hết chồng thì quay về bản tốt nhất.",
    input: "Sơ đồ tốt nhất từ bước dò",
    output: "Sơ đồ ngắn hơn, hoặc giữ nguyên nếu không rút được",
  },
  {
    name: "Kiểm lại",
    text: "Đọc lại chính file vừa ghi và kiểm hình dạng, góc xoay, khổ vải, số mảnh và độ chồng. Sơ đồ không đạt sẽ bị loại.",
    input: "File sơ đồ",
    output: "File JSON đã qua kiểm tra",
  },
]
/** Sizes whose whole set lies at 0° (or 180°) at the end of the logged run. */
const setsAt = (turned: number) => {
  const { drawn, shapes } = buildReplay("set")
  const sizes = drawn.at(-1)!.flatMap((d, i) => (d.deg === turned ? [job.s[shapes[i]][4]] : []))
  return SIZES.filter((_, z) => sizes.includes(z)).join(" và ")
}
export const RULE: Record<Mode, string> = {
  all: " Luật đang chọn: mọi mảnh nằm 0°.",
  set: ` Luật đang chọn: cả bộ cùng quay một phía. Ở lượt này bộ ${setsAt(0)} nằm 0°, bộ ${setsAt(180)} nằm 180°.`,
  free: " Luật đang chọn: từng mảnh được chọn 0° hoặc 180° trong lúc xếp.",
}

/** How long a frame stays on screen while playing (ms). */
function hold([step, , , , text]: Frame) {
  if (step < 2) return 1500
  if (step === 2) return 70
  if (step === 5 || text.startsWith("Bị kẹt") || text.startsWith("Không gỡ")) return 1100
  return 300
}

/** Playback of one logged run. It draws nothing. */
export function useReplay() {
  const [mode, setMode] = useState<Mode>("free")
  const replay = useMemo(() => buildReplay(mode), [mode])
  const { frames, drawn, shapes } = replay
  const [index, setIndex] = useState(() => frames.findIndex((f) => f[4].startsWith("Bị kẹt")))
  /** Last frame to play, null when paused. */
  const [until, setUntil] = useState<number | null>(null)
  const frame = frames[index]
  const [step, seconds, width, , text, hits] = frame
  const firstOf = (s: number) => frames.findIndex((f) => f[0] === s)
  const lastOf = (s: number) => frames.findLastIndex((f) => f[0] === s)

  useEffect(() => {
    if (until === null) return
    const timer = setTimeout(() => (index < until ? setIndex(index + 1) : setUntil(null)), index < until ? hold(frames[index]) : 0)
    return () => clearTimeout(timer)
  }, [until, index, frames])

  const pickMode = (next: Mode) => {
    const other = buildReplay(next).frames
    const same = other.findIndex((f) => (step === 3 ? f[4].startsWith("Bị kẹt") : f[0] === step))
    setUntil(null)
    setMode(next)
    setIndex(same)
  }
  const pickStep = (s: number) => {
    setIndex(firstOf(s))
    setUntil(s > 1 ? lastOf(s) : null)
  }
  const play = () => {
    if (until !== null) return setUntil(null)
    if (index === frames.length - 1) setIndex(0)
    setUntil(frames.length - 1)
  }
  const glide = until === null ? 450 : Math.min(hold(frame), index === firstOf(2) ? 700 : 320)

  return {
    mode,
    pickMode,
    step,
    pickStep,
    frames,
    index,
    seek: (i: number) => {
      setUntil(null)
      setIndex(i)
    },
    playing: until !== null,
    play,
    seconds,
    /** Strip width of this frame (mm). Steps 0 and 1 show the catalogue instead of a strip. */
    width,
    text,
    hits: new Set(hits),
    drawn: drawn[index],
    shapes,
    /** Transition time that keeps up with playback (ms). */
    glide,
  }
}
