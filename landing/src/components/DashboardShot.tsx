type CropPreset = "step1" | "step2" | "step3" | "edit" | "stack3d" | "list"

/** Shape of the visible part on phones, where a whole desktop screenshot is too small to read. */
const ASPECTS: Record<CropPreset, string> = {
  step1: "aspect-[4/3]",
  step2: "aspect-[3/2]",
  step3: "aspect-[5/2]",
  edit: "aspect-[3/2]",
  stack3d: "aspect-[4/3]",
  list: "aspect-[4/3]",
}

const IMAGE_CROPS: Record<CropPreset, string> = {
  step1:
    "w-[155%] max-w-none translate-x-0 -translate-y-[6%] md:w-full md:max-w-full md:translate-x-0 md:translate-y-0",
  step2:
    "w-[190%] max-w-none -translate-x-[6.4%] -translate-y-[27.5%] md:w-full md:max-w-full md:translate-x-0 md:translate-y-0",
  step3:
    "w-full max-w-none translate-x-0 -translate-y-[6%] md:w-full md:max-w-full md:translate-x-0 md:translate-y-0",
  edit: "w-[190%] max-w-none -translate-x-[6.4%] -translate-y-[27.5%] md:w-full md:max-w-full md:translate-x-0 md:translate-y-0",
  stack3d:
    "w-[190%] max-w-none -translate-x-[20%] -translate-y-[32%] md:w-full md:max-w-full md:translate-x-0 md:translate-y-0",
  list: "w-[190%] max-w-none translate-x-0 translate-y-0 md:w-full md:max-w-full md:max-h-[460px] md:object-cover md:object-top",
}

type DashboardShotProps = {
  src: string
  width: number
  height: number
  alt: string
  crop: CropPreset
  className?: string
}

export function DashboardShot({
  src,
  width,
  height,
  alt,
  crop,
  className = "",
}: DashboardShotProps) {
  return (
    <div
      className={`overflow-hidden ${ASPECTS[crop]} md:aspect-auto ${
        crop === "list" ? "md:max-h-[460px]" : ""
      } ${className}`}
    >
      <img
        src={src}
        width={width}
        height={height}
        alt={alt}
        loading="lazy"
        className={`block shrink-0 h-auto ${IMAGE_CROPS[crop]}`}
      />
    </div>
  )
}
