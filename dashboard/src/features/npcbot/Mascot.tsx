// Linh vật của NPC-Bot: một chiếc túi quần jean giữ các mảnh rập.
import { useId } from "react"
import "./mascot.css"

export type Mood = "idle" | "thinking" | "happy" | "sorry"

// Màu cố định, đọc được trên nền trắng, nền tối và thanh navy.
const DENIM = "#5a8ed0"
const SHADE = "#4274b7"
const INSIDE = "#274f88"
const INK = "#071d3c"
const RED = "#da241c"
const GOLD = "#ffe0ac"
const PALE = "#e6eefa"

const BODY = "M20 27Q50 35 80 27C87 25.5 88.5 30 89 36C91 52 90 68 84 77C79 84 68 88 58 93Q50 97 42 93C32 88 21 84 16 77C10 68 9 52 11 36C11.5 30 13 25.5 20 27Z"
// Mảnh thân quần: cạp hẹp, đũng cong, ống thẳng.
const PIECE = "M0 0H13C13 7 14 11 19 14L16 40H1Z"
// Mảnh kế bên có mép cong khớp với đũng, như hai mảnh xếp khít trên sơ đồ.
const MATE = "M15.5-2H31L33 40H18.5L21.5 13C17 10 15.5 6 15.5-2Z"

// Sợi chỉ đỏ hình chữ S, gợi đường cong ở trang giới thiệu.
const THREAD: Record<Mood, string> = {
  idle: "M81 6C71 1 63 8 70 14S78 25 66 32",
  thinking: "M85 8C76 1 67 7 73 14S80 25 67 32",
  happy: "M83 3C70 0 62 8 71 13S80 24 66 32",
  sorry: "M64 31C66 20 78 20 81 29S75 43 82 51",
}
// Bản nhỏ cần chữ S gọn hơn, nằm hẳn trên miệng túi.
const SMALL_THREAD = "M84 12C74 7 64 12 71 18S78 27 67 34"

function Eyes({ mood, small }: { mood: Mood; small: boolean }) {
  const gap = small ? 14 : 12
  if (mood === "happy") {
    const arc = (x: number) => `M${x - 5.5} 57q5.5-8.5 11 0`
    return <path d={arc(50 - gap) + arc(50 + gap)} fill="none" stroke={INK} strokeWidth={small ? 5 : 3.4} strokeLinecap="round" />
  }
  const y = mood === "thinking" ? (small ? 48 : 51) : mood === "sorry" ? 57 : 54
  const shift = mood === "thinking" ? -3 : 0
  const rx = small ? 5.6 : 4.6
  const glint = mood === "sorry" ? 1.5 : -2
  return <g className="mascot-eyes">
    {[50 - gap + shift, 50 + gap + shift].map(x => <g key={x}>
      <ellipse cx={x} cy={y} rx={rx} ry={rx * 1.3} fill={INK} />
      {!small && <circle cx={x + (shift ? -1.3 : 1.4)} cy={y + glint} r="1.6" fill="#fff" />}
    </g>)}
  </g>
}

function Mouth({ mood, small }: { mood: Mood; small: boolean }) {
  if (mood === "happy") return <path d={small ? "M41.5 62h17q-.5 11-8.5 11T41.5 62Z" : "M42.5 62h15q-.5 9.5-7.5 9.5T42.5 62Z"} fill={INK} stroke={INK} strokeWidth="2" strokeLinejoin="round" />
  if (mood === "thinking") return <ellipse cx="47" cy="65" rx={small ? 3.6 : 2.6} ry={small ? 3.6 : 3} fill={INK} />
  return <path d={mood === "sorry" ? "M44.5 70q5.5-5 11 0" : "M44 63q6 6 12 0"} fill="none"
    stroke={INK} strokeWidth={small ? 4.4 : 3} strokeLinecap="round" />
}

function Pieces({ mood, small }: { mood: Mood; small: boolean }) {
  const line = { stroke: INSIDE, strokeWidth: small ? 3 : 1.8, strokeLinejoin: "round" as const }
  const arrow = { stroke: INSIDE, strokeWidth: 1.5, strokeLinecap: "round" as const, strokeLinejoin: "round" as const }
  // Buồn: mảnh rập tụt vào trong túi.
  const place = mood === "sorry" ? "translate(27 19) rotate(-14)" : mood === "idle" ? "translate(26 9) rotate(-8)" : "translate(21 7) rotate(-6)"
  return <g transform={place}>
    <path d={PIECE} fill={PALE} {...line} />
    {!small && mood !== "sorry" && <path d="M7 6v13M4.5 8.5 7 6l2.5 2.5" {...arrow} />}
    {(mood === "thinking" || mood === "happy") && <g className="mascot-lay">
      <path d={MATE} fill="#a9c4ea" {...line} />
      {!small && <path d="M25.5 4v13M23 14.5l2.5 2.5 2.5-2.5" {...arrow} />}
    </g>}
  </g>
}

function Arms({ mood }: { mood: Mood }) {
  const d = mood === "happy" ? "M13 50Q4 44 5 33M87 50Q96 44 95 33"
    : mood === "thinking" ? "M13 53Q2 47 5 33M88 58Q96 62 94 70"
      : mood === "sorry" ? "M13 60Q5 70 11 83M87 60Q95 70 89 83" : "M12 57Q4 61 6 69M88 57Q96 61 94 69"
  return <path d={d} fill="none" stroke={SHADE} strokeWidth="7" strokeLinecap="round" />
}

export function Mascot({ mood = "idle", size = 96, title }: { mood?: Mood; size?: number; title?: string }) {
  const id = useId()
  const small = size < 48
  return <svg className={`mascot mascot-${mood}`} width={size} height={size} viewBox={small ? "7 7 88 89" : "0 0 100 100"} fill="none"
    role={title ? "img" : undefined} aria-labelledby={title ? id + "t" : undefined} aria-hidden={title ? undefined : true} focusable="false">
    {title && <title id={id + "t"}>{title}</title>}
    <g className={small ? undefined : "mascot-body"}>
      <path d="M17 28Q50 14 83 28L78 38H22Z" fill={INSIDE} />
      {/* Bản nhỏ hạ mảnh rập xuống để thân túi to hơn. */}
      <g transform={small ? "translate(0 7)" : undefined}><Pieces mood={mood} small={small} /></g>
      {mood !== "sorry" && <path className="mascot-thread" d={small ? SMALL_THREAD : THREAD[mood]} stroke={RED} strokeWidth={small ? 5.8 : 4.6} strokeLinecap="round" />}
      {!small && <Arms mood={mood} />}
      <path d={BODY} fill={DENIM} />
      {!small && <>
        <clipPath id={id + "c"}><path d={BODY} /></clipPath>
        <path clipPath={`url(#${id}c)`} d="M91 28C86 62 66 82 30 80L50 99 95 80Z" fill={SHADE} />
        <path d="M17 36.5Q50 44.5 83 36.5M16.5 64C17.5 70 19 74 23 77C29 81 37 83.5 45 87.5Q50 90 55 87.5C63 83.5 71 81 77 77C81 74 82.5 70 83.5 64"
          stroke={GOLD} strokeWidth="1.9" strokeDasharray="4 3.2" strokeLinecap="round" />
        <path d="M24 65h6M70 65h6" stroke="#ff9a90" strokeWidth="5" strokeLinecap="round" opacity=".6" />
      </>}
      {mood === "sorry" && <path d={THREAD.sorry} stroke={RED} strokeWidth={small ? 5.8 : 4.6} strokeLinecap="round" />}
      <Eyes mood={mood} small={small} />
      {mood === "sorry" && !small && <path d="M32 47.5 40 44.5M68 47.5 60 44.5" stroke={INK} strokeWidth="2.6" strokeLinecap="round" />}
      <Mouth mood={mood} small={small} />
      {/* Nhãn dệt chỉ hiện khi đủ lớn để đọc. */}
      {size >= 120 && <g transform="translate(37.5 74.5)">
        <rect width="25" height="10" rx="1.5" fill={PALE} />
        <path d="M4 2.7v4.6M7 2.7v4.6M4 5h3M9.5 7.3V2.7h1.7a1.3 1.3 0 0 1 0 2.7H9.5M15 7.3V2.7h2.6M15 5h2.2M19 7.3V2.7l3 4.6V2.7"
          stroke={INK} strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round" />
      </g>}
    </g>
  </svg>
}
