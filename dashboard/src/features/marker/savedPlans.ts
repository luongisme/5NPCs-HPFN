import type { PlanRow } from "../../lib/api"

/** Các kế hoạch đã xong của một mã hàng trên máy chủ, hiệu suất cao đứng đầu. */
export function useSavedPlans(_code: string): { rows: PlanRow[]; loading: boolean; error: string } {
  return { rows: [], loading: false, error: "" }
}
