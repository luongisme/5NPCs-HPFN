import type { AnchorHTMLAttributes, ButtonHTMLAttributes } from "react"

type Variant = "primary" | "navy" | "ghost-light" | "ghost-dark" | "white"

const BASE =
  "inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-[5px] font-head font-bold text-[15px] leading-tight transition-opacity duration-200 hover:opacity-90 active:opacity-80 cursor-pointer whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"

const VARIANTS: Record<Variant, string> = {
  primary: "bg-red-brand text-white hover:bg-red-deep",
  navy: "bg-navy-950 text-white hover:bg-navy-900",
  "ghost-light": "border border-navy-950 text-navy-950 bg-white hover:bg-mist",
  "ghost-dark": "border border-white text-white bg-transparent hover:bg-white/10",
  white: "bg-white text-navy-950 hover:bg-mist",
}

type LinkButtonProps = AnchorHTMLAttributes<HTMLAnchorElement> & {
  variant?: Variant
}

export function LinkButton({ variant = "primary", className = "", ...props }: LinkButtonProps) {
  return <a className={`${BASE} ${VARIANTS[variant]} ${className}`} {...props} />
}

type ActionButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant
}

export function ActionButton({
  variant = "primary",
  type = "button",
  className = "",
  ...props
}: ActionButtonProps) {
  return <button type={type} className={`${BASE} ${VARIANTS[variant]} ${className}`} {...props} />
}
