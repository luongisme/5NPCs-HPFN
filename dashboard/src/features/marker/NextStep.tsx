import { ArrowRight } from "lucide-react"
import { primaryLink } from "./ui"

/** Thanh cuối mỗi bước: một câu nói đã có gì, và đường sang bước kế tiếp. */
export function NextStep({ text, href, label }: { text: string; href: string; label: string }) {
  return <section aria-label="Bước tiếp theo" className="page-card flex flex-wrap items-center justify-between gap-3">
    <p>{text}</p>
    <a href={href} className={primaryLink}>{label}<ArrowRight className="size-4" aria-hidden="true" /></a>
  </section>
}
