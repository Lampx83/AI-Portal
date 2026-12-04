/** Khung trang trong (frontend/app/(dashboard)/layout.tsx) ẩn phần tràn: trang nội dung dài phải tự có vùng cuộn. */
import { test } from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"

const root = path.resolve(__dirname, "../../frontend/app/(dashboard)")

test("mọi trang dạng cột nội dung (container) đều bọc trong ScrollPage", { skip: !fs.existsSync(root) }, () => {
  const pages = fs
    .readdirSync(root)
    .map((d) => path.join(root, d, "page.tsx"))
    .filter((f) => fs.existsSync(f) && fs.readFileSync(f, "utf8").includes('className="container '))
  assert.ok(pages.length >= 7, `chỉ thấy ${pages.length} trang`)
  const missing = pages.filter((f) => !fs.readFileSync(f, "utf8").includes("<ScrollPage>"))
  assert.deepEqual(missing.map((f) => path.basename(path.dirname(f))), [])
})
