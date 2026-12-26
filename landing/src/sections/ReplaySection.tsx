import { Pause, Play, RotateCcw } from "lucide-react"
import { MODES, SIZES, data, num } from "../lib/data.ts"
import { PIECES, VIEW, job } from "../lib/replay.ts"
import { RULE, STEPS, useReplay } from "../lib/useReplay.ts"
import { SectionHeading } from "../components/SectionHeading.tsx"
import { PieceArrow } from "../components/PieceArrow.tsx"
import { ActionButton } from "../components/ActionButton.tsx"

export function ReplaySection() {
  const {
    mode,
    pickMode,
    step,
    pickStep,
    frames,
    index,
    seek,
    playing,
    play,
    seconds,
    width,
    text,
    hits,
    drawn,
    shapes,
    glide,
  } = useReplay()

  const isLast = index === frames.length - 1
  const playLabel = playing ? "Dừng" : isLast ? "Chạy lại" : "Chạy"
  const captionPrefix =
    step >= 2 && step <= 4
      ? `Giây ${num(seconds, Number.isInteger(seconds) ? 0 : 1)}: `
      : ""
  const currentStep = STEPS[step]
  const how = data.how.replay
  const explanation = step === 1 ? currentStep.text + RULE[mode] : currentStep.text

  // Build polyline points for best length per frame (0 means no valid solution yet).
  const bestValues = frames.map((f) => f[3]).filter((v) => v > 0)
  const minBest = bestValues.length ? Math.min(...bestValues) : 0
  const maxBest = bestValues.length ? Math.max(...bestValues) : 0
  const spanBest = Math.max(maxBest - minBest, 1)
  const sparkW = 600
  const sparkH = 38
  const sparkSegments: string[] = []
  let currentSeg: string[] = []
  frames.forEach((f, i) => {
    const val = f[3]
    if (val > 0) {
      const px = frames.length > 1 ? (i / (frames.length - 1)) * sparkW : 0
      const py = 5 + ((maxBest - val) / spanBest) * (sparkH - 10)
      currentSeg.push(`${px.toFixed(1)},${py.toFixed(1)}`)
    } else if (currentSeg.length) {
      sparkSegments.push(currentSeg.join(" "))
      currentSeg = []
    }
  })
  if (currentSeg.length) sparkSegments.push(currentSeg.join(" "))
  const cursorX = frames.length > 1 ? (index / (frames.length - 1)) * sparkW : 0
  const currentBest = frames[index][3]

  const progress = STEPS.length > 1 ? step / (STEPS.length - 1) : 0

  return (
    <section id="kien-truc" className="section-pad bg-navy-950 text-white surface-dark">
      <div className="container-site">
        <SectionHeading
          title={`HPFN xếp ${num(PIECES)} mảnh qua ${num(STEPS.length)} bước`}
          lead={`Phát lại một lượt chạy thật trên mã ${how.job}. Bấm từng bước hoặc chạy liên tục để xem cách các mảnh được đặt, dò, ép và kiểm lại.`}
          tone="dark"
        />

        {/* Top bar: rule group + live width */}
        <div className="mt-10 flex flex-wrap items-center justify-between gap-4">
          <div
            role="group"
            aria-label="Luật xoay"
            className="w-full sm:w-auto grid grid-cols-3 sm:flex items-stretch gap-2"
          >
            {MODES.map((m) => {
              const active = mode === m.key
              return (
                <button
                  key={m.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => pickMode(m.key)}
                  className={`min-h-[44px] px-2 py-2 sm:px-4 sm:py-0 rounded-[5px] text-[14px] leading-tight font-head font-bold border transition-opacity duration-200 hover:opacity-90 cursor-pointer ${
                    active
                      ? "bg-white text-navy-950 border-white"
                      : "bg-transparent text-deg0 border-white/25 hover:text-white"
                  }`}
                >
                  {m.label}
                </button>
              )
            })}
          </div>

          <div className="text-[14px] text-deg0 tabular">
            {step < 2 ? (
              <span>{`Danh mục ${num(SIZES.length)} cỡ (${num(PIECES)} mảnh)`}</span>
            ) : (
              <span>{`Đang xét dài ${num(Math.round(width))} mm`}</span>
            )}
          </div>
        </div>

        {/* Six-step process line (3x2 grid without line on phones) */}
        <div className="relative mt-8">
          <div
            aria-hidden="true"
            className="hidden md:block absolute top-[21px] left-[8.3333%] right-[8.3333%] h-[2px] bg-white/20"
          >
            <div
              className="h-full bg-red-brand origin-left transition-transform duration-300"
              style={{ transform: `scaleX(${progress})` }}
            />
          </div>

          <div className="relative z-10 grid grid-cols-3 md:grid-cols-6 gap-x-2 gap-y-5">
            {STEPS.map((s, sIdx) => {
              const reached = sIdx <= step
              const active = sIdx === step
              return (
                <button
                  key={s.name}
                  type="button"
                  aria-pressed={active}
                  onClick={() => pickStep(sIdx)}
                  className="group flex flex-col items-center gap-2.5 min-h-[44px] text-center cursor-pointer transition-opacity duration-200 hover:opacity-90"
                >
                  <span
                    className={`inline-flex items-center justify-center w-11 h-11 rounded-full border-2 font-head font-bold text-[16px] tabular transition-transform duration-200 ${
                      active
                        ? "bg-red-brand text-white border-white scale-105"
                        : reached
                          ? "bg-red-brand text-white border-red-brand"
                          : "bg-navy-950 text-deg0 border-white/25"
                    }`}
                  >
                    {sIdx + 1}
                  </span>
                  <span
                    className={`font-head text-[14px] leading-tight ${
                      active ? "font-bold text-white" : "font-medium text-deg0"
                    }`}
                  >
                    {s.name}
                  </span>
                </button>
              )
            })}
          </div>
        </div>

        {/* Full-width white SVG sheet directly on navy */}
        <div className="mt-8 min-w-0 bg-white rounded-[5px] p-2 sm:p-3 shadow-card">
          <svg
            id="replay"
            className="marker-svg"
            viewBox={`0 0 ${VIEW} ${job.W}`}
            role="img"
            aria-label={`Mô phỏng HPFN xếp ${num(PIECES)} mảnh mã ${how.job}, bước ${currentStep.name}`}
          >
            {/* Background */}
            <rect x={0} y={0} width={VIEW} height={job.W} className="marker-cloth-soft" />

            {step < 2 ? (
              <g aria-hidden="true">
                {[1, 2, 3].map((row) => (
                  <line
                    key={row}
                    x1={0}
                    y1={(row * job.W) / 4}
                    x2={VIEW}
                    y2={(row * job.W) / 4}
                    className="marker-dim-line"
                  />
                ))}
              </g>
            ) : (
              <rect x={0} y={0} width={width} height={job.W} className="marker-cloth" />
            )}

            {/* Pieces in y-up coordinates */}
            <g transform={`matrix(1 0 0 -1 0 ${job.W})`}>
              {drawn.map((d, i) => {
                const shape = job.s[shapes[i]]
                if (!shape) return null
                const [path, arrowX, arrowY, radius] = shape
                const colorClass = hits.has(i)
                  ? "piece-overlap"
                  : d.deg
                    ? "piece-deg180"
                    : "piece-deg0"
                return (
                  <g
                    key={i}
                    className={colorClass}
                    style={{
                      transform: `translate(${d.x}px, ${d.y}px) rotate(${d.deg}deg) scale(${d.scale})`,
                      opacity: d.shown ? 1 : 0,
                      transition: `transform ${glide}ms ease, opacity ${glide}ms ease`,
                    }}
                  >
                    <path d={path} className="rap" />
                    <PieceArrow arrowX={arrowX} arrowY={arrowY} radius={radius} />
                  </g>
                )
              })}
            </g>

            {/* Size labels in catalogue view (outside flipped transform) */}
            {step < 2 ? (
              <g aria-hidden="true">
                {SIZES.map((label, z) => (
                  <text
                    key={label}
                    x={50}
                    y={((z + 0.5) * job.W) / 4}
                    dominantBaseline="central"
                    className="marker-size-label"
                    fontSize={135}
                  >
                    {label}
                  </text>
                ))}
              </g>
            ) : (
              <line
                x1={width}
                y1={0}
                x2={width}
                y2={job.W}
                className="marker-end-line"
              />
            )}
          </svg>
        </div>

        {/* Playback controls directly on navy */}
        <div className="mt-6 grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
          <div className="md:col-span-3 flex items-center">
            <ActionButton id="play" variant="primary" onClick={play} className="w-full md:w-auto min-w-[140px]">
              {playing ? (
                <Pause className="w-4 h-4" aria-hidden="true" />
              ) : isLast ? (
                <RotateCcw className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Play className="w-4 h-4" aria-hidden="true" />
              )}
              <span>{playLabel}</span>
            </ActionButton>
          </div>

          <div className="md:col-span-9 min-w-0">
            <div className="flex items-center justify-between text-[14px] text-deg0 mb-1.5">
              <span>Chiều dài tốt nhất theo tiến trình</span>
              <span className="tabular font-medium text-white">
                {currentBest > 0 ? `${num(Math.round(currentBest))} mm` : "chưa có"}
              </span>
            </div>
            <svg
              aria-hidden="true"
              viewBox={`0 0 ${sparkW} ${sparkH}`}
              preserveAspectRatio="none"
              className="block w-full h-9 border-b border-white/15"
            >
              {sparkSegments.map((pts, sIdx) => (
                <polyline
                  key={sIdx}
                  points={pts}
                  className="spark-line-dark"
                  vectorEffect="non-scaling-stroke"
                />
              ))}
              <line
                x1={cursorX}
                y1={0}
                x2={cursorX}
                y2={sparkH}
                className="spark-cursor"
                vectorEffect="non-scaling-stroke"
              />
            </svg>
            <input
              type="range"
              className="hpfn-range"
              min={0}
              max={frames.length - 1}
              step={1}
              value={index}
              onChange={(e) => seek(Number(e.target.value))}
              aria-label="Tua lượt chạy"
              aria-valuetext={text}
            />
          </div>
        </div>

        {/* Caption + legend */}
        <div className="mt-4 pt-5 border-t border-white/15 flex flex-wrap items-center justify-between gap-4">
          <p id="caption" aria-live="polite" className="text-[16px] font-medium text-white min-h-[2.6rem] flex items-center">
            {`${captionPrefix}${text}`}
          </p>
          <div className="flex flex-wrap items-center gap-5 text-[14px] text-deg0 shrink-0">
            <span className="inline-flex items-center gap-2">
              <span
                aria-hidden="true"
                className="inline-block w-3.5 h-3.5 rounded-[2px] bg-deg0 border border-white/40"
              />
              <span>0°</span>
            </span>
            <span className="inline-flex items-center gap-2">
              <span
                aria-hidden="true"
                className="inline-block w-3.5 h-3.5 rounded-[2px] bg-deg180 border border-white/40"
              />
              <span>180°</span>
            </span>
            <span className="inline-flex items-center gap-2">
              <span
                aria-hidden="true"
                className="inline-block w-3.5 h-3.5 rounded-[2px] bg-overlap border border-white/40"
              />
              <span>Đang chồng</span>
            </span>
          </div>
        </div>

        {/* Three-column explanation separated by hairlines with fixed min-heights */}
        <div className="mt-6 pt-6 lg:pt-7 border-t border-white/15 grid grid-cols-2 lg:grid-cols-12 gap-y-5 lg:gap-0">
          <div className="col-span-2 lg:col-span-6 lg:pr-8 min-w-0 min-h-[140px] lg:min-h-[184px]">
            <h3 className="font-head font-bold text-[20px] lg:text-[22px] leading-[1.25] text-white">
              {`Bước ${step + 1}: ${currentStep.name}`}
            </h3>
            <p className="mt-3 text-[16px] leading-[1.65] text-deg0">{explanation}</p>
          </div>
          <div className="col-span-1 lg:col-span-3 pr-4 sm:pr-6 lg:px-8 lg:border-l lg:border-white/15 pt-4 lg:pt-0 border-t lg:border-t-0 border-white/15 min-w-0 min-h-[84px] lg:min-h-[140px]">
            <div className="font-head font-bold text-[15px] text-white">Đầu vào</div>
            <p className="mt-2 text-[14px] sm:text-[15px] leading-[1.55] sm:leading-[1.6] text-deg0">
              {currentStep.input}
            </p>
          </div>
          <div className="col-span-1 lg:col-span-3 pl-4 sm:pl-6 lg:pl-8 border-l border-white/15 pt-4 lg:pt-0 border-t lg:border-t-0 border-white/15 min-w-0 min-h-[84px] lg:min-h-[140px]">
            <div className="font-head font-bold text-[15px] text-white">Đầu ra</div>
            <p className="mt-2 text-[14px] sm:text-[15px] leading-[1.55] sm:leading-[1.6] text-deg0">
              {currentStep.output}
            </p>
          </div>
        </div>

        <p className="mt-6 pt-5 border-t border-white/15 text-[14px] text-deg0">
          {`Lượt chạy ${num(how.secs)} giây trên mã ${how.job} với ${num(how.threads)} luồng CPU, chỉ giữ các thời điểm chính. Lượt này ngắn nên không dùng để so với bảng kết quả.`}
        </p>
      </div>
    </section>
  )
}
