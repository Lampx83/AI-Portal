import { test } from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { parseOpenAlex, buildOpenAlexUrl } from "../src/lib/literature/sources/openalex"
import { parseCrossref, buildCrossrefUrl, isOpenLicense } from "../src/lib/literature/sources/crossref"
import { parseEuropePmc, buildEuropePmcUrl } from "../src/lib/literature/sources/europepmc"
import { parseArxiv, buildArxivUrl } from "../src/lib/literature/sources/arxiv"
import { parseSemanticScholar, buildSemanticScholarUrl } from "../src/lib/literature/sources/semanticscholar"
import { parseCore, buildCoreUrl } from "../src/lib/literature/sources/core"
import { parseLibrary, buildLibraryUrl, librarySource } from "../src/lib/literature/sources/library"
import { setSettingsCache } from "../src/lib/settings"
import { getAllowedKeys } from "../src/lib/runtime-config"
import {
  abstractFromInvertedIndex,
  classifyType,
  firstAuthorSurname,
  normalizeDoi,
  normalizeTitle,
  queryTokens,
  stripTags,
} from "../src/lib/literature/normalize"

const FX = path.join(__dirname, "fixtures", "literature")
const json = (f: string) => JSON.parse(fs.readFileSync(path.join(FX, f), "utf8"))

test("normalizeDoi: bỏ tiền tố URL, chữ thường, từ chối chuỗi không phải DOI", () => {
  assert.equal(normalizeDoi("https://doi.org/10.1080/13562517.2013.827653"), "10.1080/13562517.2013.827653")
  assert.equal(normalizeDoi("DOI: 10.18608/JLA.2014.11.2"), "10.18608/jla.2014.11.2")
  assert.equal(normalizeDoi("http://dx.doi.org/10.1000/ABC."), "10.1000/abc")
  assert.equal(normalizeDoi("not a doi"), undefined)
  assert.equal(normalizeDoi(undefined), undefined)
})

test("normalizeTitle gộp dấu, hoa/thường, thẻ HTML và dấu câu", () => {
  assert.equal(normalizeTitle("Phân tích học tập: <i>Tổng quan</i>!"), "phan tich hoc tap tong quan")
  assert.equal(normalizeTitle("An Overview of Learning-Analytics"), normalizeTitle("an overview of learning analytics"))
})

test("stripTags bỏ JATS và giải mã thực thể", () => {
  assert.equal(stripTags("<jats:p>A &amp; B <jats:italic>x</jats:italic></jats:p>"), "A & B x")
})

test("abstractFromInvertedIndex ghép lại đúng thứ tự, bỏ qua dữ liệu hỏng", () => {
  assert.equal(abstractFromInvertedIndex({ is: [1], Learning: [0], great: [2, 4], very: [3] }), "Learning is great very great")
  assert.equal(abstractFromInvertedIndex({}), undefined)
  assert.equal(abstractFromInvertedIndex(null), undefined)
  assert.equal(abstractFromInvertedIndex({ a: ["x"], b: [-1], c: [9999999] }), undefined)
})

test("firstAuthorSurname hỗ trợ 'Họ, Tên' và 'Tên Họ'", () => {
  assert.equal(firstAuthorSurname(["Nguyễn, An"]), "nguyen")
  assert.equal(firstAuthorSurname(["An Nguyễn"]), "nguyen")
  assert.equal(firstAuthorSurname([]), "")
})

test("classifyType: suy đoán loại bài từ tiêu đề; preprint/sách theo loại nguồn", () => {
  assert.equal(classifyType({ title: "A systematic review of learning analytics" }).type, "review")
  assert.equal(classifyType({ title: "Tổng quan về học tập thích ứng" }).type, "review")
  assert.equal(classifyType({ title: "Development and validation of a scale for student engagement" }).type, "method")
  assert.equal(classifyType({ title: "Book Review: Learning Analytics Explained" }).type, "other")
  assert.equal(classifyType({ title: "Effects of X on Y" }).type, "empirical")
  assert.equal(classifyType({ title: "Effects of X on Y" }).inferred, true)
  assert.equal(classifyType({ title: "Anything", sourceType: "posted-content" }).type, "preprint")
  assert.equal(classifyType({ title: "Anything", sourceType: "book-chapter" }).type, "book")
})

test("queryTokens: bỏ toán tử và ký tự đặc biệt, giới hạn số từ", () => {
  assert.deepEqual(queryTokens('learning AND "analytics" (2020) x'), ["learning", "analytics", "2020"])
  assert.equal(queryTokens("a b c d e f g h i j k l m n", 5).length, 0)
  assert.equal(queryTokens("alpha beta gamma delta epsilon zeta eta theta iota", 4).length, 4)
})

// --- Fixture thật (truy vấn "learning analytics", 30/11/2026) ---

test("OpenAlex: chuẩn hoá bản ghi thật, ghép abstract từ chỉ mục đảo, cờ OA", () => {
  const ps = parseOpenAlex(json("openalex.json"))
  assert.equal(ps.length, 3)
  const a = ps[0]
  assert.equal(a.doi, "10.1080/13562517.2013.827653")
  assert.equal(a.key, "doi:10.1080/13562517.2013.827653")
  assert.equal(a.title, "An overview of learning analytics")
  assert.equal(a.year, 2013)
  assert.equal(a.isOpenAccess, true)
  assert.ok(a.oaUrl?.startsWith("https://"))
  assert.equal(a.venue, "Teaching in Higher Education")
  assert.ok((a.citationCount ?? 0) > 100)
  assert.ok(a.abstract && a.abstract.startsWith("Learning analytics"))
  assert.deepEqual(a.sources, ["openalex"])
  assert.equal(ps[2].type, "book")
  assert.equal(ps[1].doi, undefined)
  assert.ok(ps[1].key.startsWith("openalex:W"))
})

test("Crossref: chuẩn hoá bản ghi thật, JATS abstract được làm sạch, OA chỉ khi giấy phép mở", () => {
  const ps = parseCrossref(json("crossref.json"))
  assert.ok(ps.length >= 1)
  const a = ps[0]
  assert.equal(a.doi, "10.18608/jla.2014.11.2")
  assert.equal(a.authors[0], "George Siemens")
  assert.equal(a.year, 2014)
  assert.equal(a.venue, "Journal of Learning Analytics")
  assert.ok(a.abstract && !a.abstract.includes("<"))
  assert.equal(a.isOpenAccess, true) // CC BY-NC-ND
  assert.equal(a.citationCount, 30)
  assert.equal(isOpenLicense([{ URL: "https://www.elsevier.com/tdm/userlicense/1.0/" }]), false)
  assert.equal(isOpenLicense([{ URL: "http://creativecommons.org/licenses/by/4.0" }]), true)
  assert.equal(isOpenLicense(undefined), false)
})

test("Europe PMC: preprint, bài tổng quan, cờ OA theo isOpenAccess/inEPMC", () => {
  const ps = parseEuropePmc(json("europepmc.json"))
  assert.equal(ps.length, 3)
  assert.equal(ps[0].type, "preprint")
  assert.equal(ps[0].isOpenAccess, false)
  assert.equal(ps[1].type, "review")
  assert.equal(ps[1].isOpenAccess, false)
  assert.equal(ps[2].isOpenAccess, true)
  assert.equal(ps[2].venue, "Frontiers in psychology")
  assert.equal(ps[2].language, "en")
  assert.ok(ps[2].authors.length > 0)
  assert.ok(ps[2].url?.startsWith("https://europepmc.org/article/MED/"))
})

test("arXiv: bóc Atom XML, luôn truy cập mở + preprint, DOI từ arxiv:doi, bỏ hậu tố phiên bản", () => {
  const ps = parseArxiv(fs.readFileSync(path.join(FX, "arxiv.xml"), "utf8"))
  assert.equal(ps.length, 3)
  assert.equal(ps[0].title, "Exploring Student Expectations and Confidence in Learning Analytics")
  assert.equal(ps[0].isOpenAccess, true)
  assert.equal(ps[0].type, "preprint")
  assert.equal(ps[0].doi, "10.1145/3636555.3636923")
  assert.equal(ps[0].year, 2026)
  assert.equal(ps[0].url, "https://arxiv.org/abs/2601.05082")
  assert.ok(ps[0].oaUrl?.includes("arxiv.org/pdf/2601.05082"))
  assert.ok(ps[0].authors.includes("Hayk Asatryan"))
  assert.deepEqual(parseArxiv("<feed></feed>"), [])
})

test("Semantic Scholar (theo tài liệu, chưa kiểm chứng khoá thật): chuẩn hoá và loại Review", () => {
  const ps = parseSemanticScholar(json("semanticscholar.doc-based.json"))
  assert.equal(ps.length, 2)
  assert.equal(ps[0].doi, "10.1000/example.la.2021")
  assert.equal(ps[0].type, "review")
  assert.equal(ps[0].isOpenAccess, true)
  assert.equal(ps[0].oaUrl, "https://example.test/la-dashboards.pdf")
  assert.equal(ps[0].citationCount, 312)
  assert.equal(ps[1].year, undefined)
  assert.equal(ps[1].isOpenAccess, false)
  assert.deepEqual(parseSemanticScholar({ data: null }), [])
})

test("CORE (theo tài liệu, chưa kiểm chứng khoá thật): mọi kết quả là truy cập mở", () => {
  const ps = parseCore(json("core.doc-based.json"))
  assert.equal(ps.length, 2)
  assert.ok(ps.every((p) => p.isOpenAccess))
  assert.equal(ps[0].year, 2019)
  assert.equal(ps[0].language, "en")
  assert.equal(ps[0].oaUrl, "https://core.example.test/download/123456.pdf")
  assert.equal(ps[0].venue, "Open Learning Journal")
  assert.equal(ps[1].language, "vi") // phát hiện từ dấu tiếng Việt trong tiêu đề
})

test("Thư viện: URL mẫu và phản hồi dạng chung", () => {
  assert.equal(buildLibraryUrl("https://lib.example.test/s?q={query}", "kinh tế"), "https://lib.example.test/s?q=kinh%20t%E1%BA%BF")
  assert.equal(buildLibraryUrl("https://lib.example.test/s", "a b"), "https://lib.example.test/s?q=a%20b")
  assert.equal(buildLibraryUrl("ftp://x", "a"), null)
  assert.equal(parseLibrary({ items: [{ title: "Giáo trình Kinh tế vi mô", year: 2020, authors: ["A"] }, { year: 1 }] }).length, 1)
  assert.equal(parseLibrary([{ title: "T" }]).length, 1)
  assert.deepEqual(parseLibrary("x"), [])
})

test("URL truy vấn: bộ lọc năm / OA được chuyển đúng cú pháp từng nguồn; khoá không lọt vào URL khi không có", () => {
  const o = { limit: 20, yearFrom: 2015, yearTo: 2020, oaOnly: true }
  const oa = new URL(buildOpenAlexUrl("learning analytics", o))
  assert.equal(oa.searchParams.get("filter"), "from_publication_date:2015-01-01,to_publication_date:2020-12-31,is_oa:true")
  assert.equal(oa.searchParams.get("api_key"), null)
  assert.equal(new URL(buildOpenAlexUrl("x", o, "K", "a@b.c")).searchParams.get("api_key"), "K")
  const cr = new URL(buildCrossrefUrl("learning analytics", o))
  assert.equal(cr.searchParams.get("filter"), "from-pub-date:2015,until-pub-date:2020,has-license:true")
  assert.equal(cr.searchParams.get("mailto"), null)
  const ep = new URL(buildEuropePmcUrl("learning analytics", o))
  assert.match(ep.searchParams.get("query")!, /PUB_YEAR:\[2015 TO 2020\]/)
  assert.match(ep.searchParams.get("query")!, /OPEN_ACCESS:y/)
  const ax = new URL(buildArxivUrl("learning analytics", o))
  assert.match(ax.searchParams.get("search_query")!, /all:learning AND all:analytics/)
  assert.match(ax.searchParams.get("search_query")!, /submittedDate:\[201501010000 TO 202012312359\]/)
  const ss = buildSemanticScholarUrl("learning analytics", o)
  assert.match(ss, /year=2015-2020/)
  assert.match(ss, /&openAccessPdf$/)
  const co = new URL(buildCoreUrl("learning analytics", o))
  assert.equal(co.pathname, "/v3/search/works/", "thiếu dấu / cuối thì CORE trả 301")
  assert.equal(co.searchParams.get("q"), "learning analytics AND yearPublished>=2015 AND yearPublished<=2020")
})

test("Thư viện KTQD: đọc được phản hồi của công cụ tra cứu thư viện (cột tiếng Việt), xen kẽ các loại tài liệu", () => {
  const ps = parseLibrary(json("library.searchapp.json"))
  assert.equal(ps.length, 6, "dòng không có nhan đề thì bỏ")
  assert.deepEqual(
    ps.slice(0, 4).map((p) => p.venue),
    ["Sách tiếng Việt", "ProQuest Ebook Central", "Luận án (thư viện số)", "OER (thư viện số)"],
    "API xếp hết sách in lên đầu; phải xen kẽ để luận án, ebook không bị cắt mất"
  )
  const [book, ebook, thesis, oer] = ps
  assert.equal(book.title, "Lập trình Java cơ bản / Nguyễn Văn A")
  assert.deepEqual(book.authors, ["Nguyễn, Văn A"])
  assert.equal(book.year, 2021, "sách in chỉ có năm trong cột «Xuất bản»")
  assert.equal(book.type, "book")
  assert.equal(book.abstract, undefined, "cột «Ghi chú» không phải tóm tắt")
  assert.equal(book.key, "library:1_a:VV001")
  assert.equal(ebook.url, "https://ebook.example.test/docDetail?docID=1")
  assert.equal(ebook.isOpenAccess, false)
  assert.deepEqual(thesis.authors, ["Trần, Thị B", "Lê, Văn C"])
  assert.equal(thesis.abstract, "Tóm tắt mẫu.")
  assert.equal(oer.isOpenAccess, true)
  assert.equal(oer.oaUrl, "https://oer.example.test/java")
})

test("nguồn thư viện: mỗi bản triển khai tự đặt tên tab; mặc định là tên chung", () => {
  setSettingsCache({ LIBRARY_SEARCH_LABEL: "" })
  assert.equal(librarySource.label, "Thư viện")
  setSettingsCache({ LIBRARY_SEARCH_LABEL: "ThuVienMau" })
  assert.equal(librarySource.label, "ThuVienMau")
  setSettingsCache({ LIBRARY_SEARCH_LABEL: "" })
  assert.ok(librarySource.settingKeys.includes("LIBRARY_SEARCH_LABEL"), "quản trị viên đổi được ở ô khoá")
  assert.ok(getAllowedKeys().has("LIBRARY_SEARCH_LABEL"), "không nằm trong danh sách này thì lưu và nạp đều bị bỏ qua")
})
