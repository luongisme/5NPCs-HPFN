type PieceArrowProps = {
  arrowX: number
  arrowY: number
  radius: number
}

/** Grain-direction arrow along +x inside a piece's local coordinate frame. */
export function PieceArrow({ arrowX, arrowY, radius }: PieceArrowProps) {
  if (radius < 22) return null
  const half = Math.min(radius * 0.8, 120)
  const head = Math.min(half * 0.45, 28)
  const x0 = arrowX - half
  const x1 = arrowX + half
  const d = `M${x0} ${arrowY}L${x1} ${arrowY}M${x1 - head} ${arrowY + head * 0.58}L${x1} ${arrowY}L${x1 - head} ${arrowY - head * 0.58}`
  return <path d={d} className="piece-arrow" aria-hidden="true" />
}
