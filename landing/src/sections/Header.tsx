import { useEffect, useRef, useState } from "react"
import { Menu, X } from "lucide-react"
import { DASHBOARD, HAS_DASHBOARD } from "../lib/data.ts"
import { LinkButton } from "../components/ActionButton.tsx"

const NAV_LINKS = [
  { href: "#cach-lam", label: "Cách làm" },
  { href: "#kien-truc", label: "Kiến trúc" },
  { href: "#ket-qua", label: "Kết quả" },
  { href: "#tinh-nang", label: "Tính năng" },
  { href: "#hoi-dap", label: "Hỏi đáp" },
  { href: "#nhom", label: "Nhóm" },
]

const OBSERVED_IDS = ["dau-trang", ...NAV_LINKS.map((item) => item.href.slice(1))]

export function Header() {
  const [open, setOpen] = useState(false)
  const [activeHref, setActiveHref] = useState("")
  const headerRef = useRef<HTMLElement>(null)
  const menuButtonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false)
        menuButtonRef.current?.focus()
      }
    }

    const onPointerDown = (e: PointerEvent) => {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }

    const onScroll = () => {
      setOpen(false)
    }

    document.addEventListener("keydown", onKeyDown)
    document.addEventListener("pointerdown", onPointerDown)
    window.addEventListener("scroll", onScroll, { passive: true, once: true })

    return () => {
      document.removeEventListener("keydown", onKeyDown)
      document.removeEventListener("pointerdown", onPointerDown)
      window.removeEventListener("scroll", onScroll)
    }
  }, [open])

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return

    const elements = OBSERVED_IDS.map((id) => document.getElementById(id)).filter(
      (el): el is HTMLElement => el !== null,
    )
    if (!elements.length) return

    const visible = new Map<string, number>()

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            visible.set(entry.target.id, entry.intersectionRect.height)
          } else {
            visible.delete(entry.target.id)
          }
        }

        if (visible.has("dau-trang")) {
          setActiveHref("")
          return
        }

        let bestId = ""
        let bestHeight = -1
        for (const id of OBSERVED_IDS) {
          if (id === "dau-trang") continue
          const height = visible.get(id)
          if (height !== undefined && height >= bestHeight) {
            bestHeight = height
            bestId = id
          }
        }

        if (bestId) {
          setActiveHref(`#${bestId}`)
          return
        }

        let passedId = ""
        for (const el of elements) {
          if (el.getBoundingClientRect().top <= 96) {
            passedId = el.id
          }
        }
        setActiveHref(passedId && passedId !== "dau-trang" ? `#${passedId}` : "")
      },
      { rootMargin: "-88px 0px -55% 0px", threshold: 0 },
    )

    for (const el of elements) observer.observe(el)
    return () => observer.disconnect()
  }, [])

  return (
    <header
      ref={headerRef}
      className="sticky top-0 z-40 bg-navy-950 text-white surface-dark border-b border-white/15"
    >
      <div className="container-site flex items-center justify-between gap-2 sm:gap-4 min-h-[72px]">
        <a
          href="#dau-trang"
          className="inline-flex items-center gap-2 sm:gap-2.5 min-h-[44px] pr-1 sm:pr-2 font-head font-bold text-[20px] tracking-[0.04em] text-white shrink-0"
        >
          <img
            src="/icons/favicon.svg"
            alt=""
            width={32}
            height={32}
            className="w-8 h-8 rounded-[5px] shrink-0"
          />
          <span>HPFN</span>
        </a>

        <nav aria-label="Điều hướng chính" className="hidden lg:flex items-center gap-1">
          {NAV_LINKS.map((item) => {
            const isCurrent = activeHref === item.href
            return (
              <a
                key={item.href}
                href={item.href}
                aria-current={isCurrent ? "location" : undefined}
                className={`inline-flex items-center min-h-[44px] px-3.5 text-[15px] font-medium border-b-2 transition-opacity duration-200 ${
                  isCurrent
                    ? "text-white border-red-brand"
                    : "text-deg0 border-transparent hover:text-white hover:opacity-90"
                }`}
              >
                {item.label}
              </a>
            )
          })}
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          {HAS_DASHBOARD ? (
            <LinkButton href={DASHBOARD.list} variant="primary">
              Mở dashboard
            </LinkButton>
          ) : null}
          <button
            ref={menuButtonRef}
            type="button"
            className="lg:hidden inline-flex items-center justify-center min-w-[44px] min-h-[44px] rounded-[5px] text-white border border-white/25 hover:bg-white/10 cursor-pointer"
            aria-expanded={open}
            aria-controls="mobile-nav"
            aria-label={open ? "Đóng menu" : "Mở menu"}
            onClick={() => setOpen((prev) => !prev)}
          >
            {open ? <X className="w-5 h-5" aria-hidden="true" /> : <Menu className="w-5 h-5" aria-hidden="true" />}
          </button>
        </div>
      </div>

      {open ? (
        <nav
          id="mobile-nav"
          aria-label="Menu di động"
          className="lg:hidden bg-navy-900 border-t border-white/15"
        >
          <div className="container-site py-3 flex flex-col gap-1">
            {NAV_LINKS.map((item) => {
              const isCurrent = activeHref === item.href
              return (
                <a
                  key={item.href}
                  href={item.href}
                  aria-current={isCurrent ? "location" : undefined}
                  onClick={() => setOpen(false)}
                  className={`inline-flex items-center min-h-[44px] pl-3 pr-2 text-[16px] font-medium border-l-[3px] ${
                    isCurrent
                      ? "text-white border-red-brand"
                      : "text-deg0 border-transparent hover:text-white"
                  }`}
                >
                  {item.label}
                </a>
              )
            })}
          </div>
        </nav>
      ) : null}
    </header>
  )
}
