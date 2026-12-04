// Tìm phương pháp trong danh mục: không phân biệt hoa thường và dấu tiếng Việt.
// Thuần TypeScript để thử được bằng node: backend/tests/method-search.test.ts.

export interface SearchableMethod {
  code: string
  labelVi: string
  labelEn: string
  group: string
}

export function foldText(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
}

/** Mọi từ trong câu tìm đều phải có trong tên (Việt/Anh), mã hoặc tên nhóm. Câu tìm trống → mảng rỗng. */
export function searchMethods<M extends SearchableMethod>(methods: readonly M[], query: string, groupLabel: (group: string) => string = (g) => g): M[] {
  const words = foldText(query).split(" ").filter(Boolean)
  if (!words.length) return []
  return methods.filter((m) => {
    const hay = foldText(`${m.labelVi} ${m.labelEn} ${m.code} ${groupLabel(m.group)}`)
    return words.every((w) => hay.includes(w))
  })
}
