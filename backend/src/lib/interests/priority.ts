/** Mức độ quan tâm người dùng tự đặt cho một chủ đề, lưu bằng trọng số sẵn có của user_interests. */
export const PRIORITY_WEIGHT = { high: 1, medium: 0.8, low: 0.3 } as const
export type InterestPriority = keyof typeof PRIORITY_WEIGHT

export function isPriority(v: unknown): v is InterestPriority {
  return v === "high" || v === "medium" || v === "low"
}

export function priorityOf(weight: number): InterestPriority {
  return weight >= 0.95 ? "high" : weight >= 0.5 ? "medium" : "low"
}
