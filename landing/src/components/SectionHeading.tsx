type SectionHeadingProps = {
  title: string
  lead?: string
  align?: "left" | "center"
  tone?: "light" | "dark"
  id?: string
}

export function SectionHeading({
  title,
  lead,
  align = "left",
  tone = "light",
  id,
}: SectionHeadingProps) {
  const centered = align === "center"
  const isDark = tone === "dark"

  return (
    <div className={centered ? "text-center max-w-3xl mx-auto" : "max-w-3xl"}>
      <h2
        id={id}
        className={`font-head text-[28px] sm:text-[36px] lg:text-[42px] font-bold uppercase tracking-[0.02em] leading-[1.2] ${
          isDark ? "text-white" : "text-navy-950"
        }`}
      >
        {title}
      </h2>
      <span
        aria-hidden="true"
        className={`section-rule mt-4 ${centered ? "mx-auto" : ""}`}
      />
      {lead ? (
        <p
          className={`mt-4 text-[17px] lg:text-[18px] leading-[1.6] ${
            isDark ? "text-deg0" : "text-ink-soft"
          }`}
        >
          {lead}
        </p>
      ) : null}
    </div>
  )
}
