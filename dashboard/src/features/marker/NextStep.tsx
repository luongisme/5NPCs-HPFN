import { ArrowRight } from "lucide-react"
import { primaryLink } from "./ui"

/** Thanh cuối mỗi bước: một câu nói đã có gì, và đường sang bước kế tiếp. */
export function NextStep({ text, href, label, slim }: { text: string; href: string; label: string; slim?: boolean }) {
  return <section aria-label="Bước tiếp theo" className={slim
    ? "flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line bg-surface px-4 py-1 text-xs"
    : "page-card flex flex-wrap items-center justify-between gap-3"}>
    <p>{text}</p>
    <a href={href} className={slim ? "inline-flex min-h-7 items-center gap-2 font-semibold text-accent" : primaryLink}>{label}<ArrowRight className="size-4" aria-hidden="true" /></a>
  </section>
}
