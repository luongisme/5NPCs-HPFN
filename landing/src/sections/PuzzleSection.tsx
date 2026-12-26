import { RotateCcw, RotateCw, Sparkles } from "lucide-react"
import { SIZES, data, num } from "../lib/data.ts"
import { VIEW } from "../lib/puzzle.ts"
import { GLIDE, usePuzzle } from "../lib/usePuzzle.ts"
import { SectionHeading } from "../components/SectionHeading.tsx"
import { PieceArrow } from "../components/PieceArrow.tsx"
import { ActionButton } from "../components/ActionButton.tsx"

export function PuzzleSection() {
  const { toy } = data
  const {
    poses,
    selected,
    hits,
    gliding,
    length,
    efficiency,
    message,
    turnSelected,
    solve,
    reset,
    svgProps,
    pieceProps,
  } = usePuzzle()

  return (
    <section id="tu-xep" className="section-pad bg-white">
      <div className="container-site">
        <SectionHeading
          title="Thử tự xếp một chiếc quần"
          lead={`Kéo thả ${num(data.toy.p.length)} mảnh lớn cỡ ${SIZES[data.toy.s[0][4]]} trên khổ vải thật, cố xếp ngắn gần bằng HPFN mà không để mảnh nào đè lên nhau.`}
        />

        <div className="mt-8 lg:mt-12 grid grid-cols-1 lg:grid-cols-[minmax(0,7fr)_minmax(296px,3fr)] lg:grid-rows-[auto_auto_1fr] lg:gap-x-10 items-start">
          {/* 1. Board (~70% on desktop, first on phones) */}
          <div className="min-w-0 order-1 lg:col-start-1 lg:row-start-1 lg:row-span-3">
            <div className="relative h-6 sm:h-7 mb-1 sm:mb-1.5 overflow-x-clip" aria-hidden="true">
              <span
                className="absolute top-0 whitespace-nowrap -translate-x-1/2 px-2.5 py-0.5 rounded-[5px] bg-red-deep text-white font-head font-bold text-[14px] leading-tight tabular"
                style={{ left: `${Math.min(82, Math.max(18, (toy.L / VIEW) * 100))}%` }}
              >
                {`Mức HPFN: ${num(toy.L)} mm`}
              </span>
            </div>
            <svg
              id="toy"
              className="marker-svg"
              viewBox={`0 0 ${VIEW} ${toy.W}`}
              style={{ touchAction: "pan-y" }}
              {...svgProps}
            >
              {/* Cloth area */}
              <rect x={0} y={0} width={VIEW} height={toy.W} className="marker-cloth" />

              {/* Current used length guide */}
              <line
                x1={length}
                y1={0}
                x2={length}
                y2={toy.W}
                className="marker-base-line"
              />

              {/* HPFN target line */}
              <line
                x1={toy.L}
                y1={0}
                x2={toy.L}
                y2={toy.W}
                className="marker-target-line"
              />

              {/* Interactive pieces in y-up coordinates */}
              <g transform={`matrix(1 0 0 -1 0 ${toy.W})`}>
                {/* Enlarged touch hit targets below all visible pieces so visible pieces always win */}
                <g aria-hidden="true">
                  {poses.map(([shapeIdx, x, y, turned], i) => {
                    const shape = toy.s[shapeIdx]
                    if (!shape) return null
                    const [path] = shape
                    const { onPointerDown, onDoubleClick } = pieceProps(i)
                    return (
                      <g
                        key={i}
                        style={{
                          touchAction: "none",
                          transform: `translate(${x}px, ${y}px) rotate(${turned ? 180 : 0}deg)`,
                          transition: gliding ? `transform ${GLIDE}ms ease` : "none",
                        }}
                        onPointerDown={onPointerDown}
                        onDoubleClick={onDoubleClick}
                      >
                        <path d={path} className="piece-hit" />
                      </g>
                    )
                  })}
                </g>

                {poses.map(([shapeIdx, x, y, turned], i) => {
                  const shape = toy.s[shapeIdx]
                  if (!shape) return null
                  const [path, arrowX, arrowY, radius] = shape
                  const colorClass = hits.has(i)
                    ? "piece-overlap"
                    : turned
                      ? "piece-deg180"
                      : "piece-deg0"
                  const selectedClass = selected === i ? "is-selected" : ""
                  return (
                    <g
                      key={i}
                      className={`piece ${colorClass} ${selectedClass}`}
                      style={{
                        touchAction: "none",
                        transform: `translate(${x}px, ${y}px) rotate(${turned ? 180 : 0}deg)`,
                        transition: gliding ? `transform ${GLIDE}ms ease` : "none",
                      }}
                      {...pieceProps(i)}
                    >
                      <path d={path} className="rap" />
                      <PieceArrow arrowX={arrowX} arrowY={arrowY} radius={radius} />
                    </g>
                  )
                })}
              </g>
            </svg>
          </div>

          {/* 2. Colour legend */}
          <div className="min-w-0 order-2 mt-2.5 lg:mt-4 lg:col-start-1 lg:row-start-4 flex flex-wrap items-center gap-4 text-[14px] text-ink-soft">
            <span className="inline-flex items-center gap-2">
              <span
                aria-hidden="true"
                className="inline-block w-3.5 h-3.5 rounded-[2px] bg-deg0 border border-navy-950"
              />
              <span>0°</span>
            </span>
            <span className="inline-flex items-center gap-2">
              <span
                aria-hidden="true"
                className="inline-block w-3.5 h-3.5 rounded-[2px] bg-deg180 border border-navy-950"
              />
              <span>180°</span>
            </span>
            <span className="inline-flex items-center gap-2">
              <span
                aria-hidden="true"
                className="inline-block w-3.5 h-3.5 rounded-[2px] bg-overlap border border-navy-950"
              />
              <span>Đang chồng</span>
            </span>
          </div>

          {/* 3. Message */}
          <div className="min-w-0 order-3 mt-2.5 lg:mt-0 lg:border-l lg:border-line lg:pl-8 lg:col-start-2 lg:row-start-2 lg:self-stretch">
            <p
              id="message"
              aria-live="polite"
              className="text-[14px] sm:text-[15px] leading-[1.5] text-ink min-h-[2.8em] lg:pt-5 lg:pb-6 lg:border-t lg:border-line lg:text-[15px] lg:leading-[1.6] lg:min-h-[4.8em]"
            >
              {message}
            </p>
          </div>

          {/* 4. Buttons */}
          <div className="min-w-0 order-4 mt-2.5 grid grid-cols-[auto_1fr] sm:grid-cols-2 gap-2 sm:gap-2.5 lg:mt-0 lg:flex lg:flex-col lg:gap-2.5 lg:border-l lg:border-line lg:pl-8 lg:col-start-2 lg:row-start-3 lg:self-stretch">
            <ActionButton
              variant="primary"
              disabled={gliding}
              onClick={solve}
              className="w-full col-span-2 order-3 lg:order-1"
            >
              <Sparkles className="w-4 h-4" aria-hidden="true" />
              <span>Để HPFN xếp</span>
            </ActionButton>
            <ActionButton
              variant="ghost-light"
              disabled={selected < 0 || gliding}
              onClick={turnSelected}
              className="w-full order-1 lg:order-2"
            >
              <RotateCw className="w-4 h-4" aria-hidden="true" />
              <span>Xoay 180°</span>
            </ActionButton>
            <ActionButton
              variant="ghost-light"
              disabled={gliding}
              onClick={reset}
              className="w-full order-2 lg:order-3"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              <span>Xếp lại từ đầu</span>
            </ActionButton>
          </div>

          {/* 5. Stats */}
          <dl
            id="stats"
            className="min-w-0 order-5 mt-6 pt-5 border-t border-line lg:mt-0 lg:pt-0 lg:pb-6 lg:border-t-0 lg:border-l lg:border-line lg:pl-8 lg:col-start-2 lg:row-start-1 lg:self-stretch"
          >
            <div className="pb-4 lg:pb-5 border-b border-line">
              <dt className="text-[14px] text-ink-soft">Chiều dài hiện tại</dt>
              <dd className="mt-1.5 font-head font-bold text-[36px] sm:text-[40px] xl:text-[52px] leading-[1.1] text-navy-950 tabular whitespace-nowrap">
                {`${num(length)}\u00a0mm`}
              </dd>
            </div>
            <div className="pt-4 lg:pt-5 grid grid-cols-2 gap-4">
              <div className="min-w-0">
                <dt className="text-[14px] text-ink-soft">Hiệu suất</dt>
                <dd className="mt-1 font-head font-bold text-[22px] sm:text-[24px] lg:text-[20px] xl:text-[24px] leading-[1.2] text-navy-950 tabular whitespace-nowrap">
                  {efficiency === null ? "chưa tính" : `${num(efficiency, 1)}%`}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-[14px] text-ink-soft">Mảnh chồng</dt>
                <dd
                  className={`mt-1 font-head font-bold text-[22px] sm:text-[24px] lg:text-[20px] xl:text-[24px] leading-[1.2] tabular whitespace-nowrap ${
                    hits.size > 0 ? "text-red-deep" : "text-navy-950"
                  }`}
                >
                  {num(hits.size)}
                </dd>
              </div>
            </div>
          </dl>

          {/* 6. How-to text by pointer type */}
          <div className="min-w-0 order-6 mt-5 lg:mt-3 lg:col-start-1 lg:row-start-5 text-[14px] text-ink-soft">
            <p className="max-w-xl pointer-coarse:hidden">
              Cách dùng: kéo mảnh để dời; bấm đúp hoặc nhấn phím R để xoay 180°; nhấn phím mũi tên để dời từng bước (giữ Shift để dời 50 mm).
            </p>
            <p className="max-w-xl hidden pointer-coarse:block">
              Chạm một mảnh rồi kéo để dời. Bấm Xoay 180° để đổi chiều mảnh đang chọn.
            </p>
          </div>
        </div>
      </div>
    </section>
  )
}
