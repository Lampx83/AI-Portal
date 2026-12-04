/**
 * «Nên đọc ở giai đoạn này» (hàm THUẦN): với mỗi giai đoạn dự án là
 *   - câu hỏi cần trả lời khi đọc,
 *   - vài nhóm bài (mỗi nhóm một truy vấn, bộ lọc và cách xếp riêng) theo chủ đề và phương pháp của dự án,
 *   - tài liệu hướng dẫn không phải bài báo (chuẩn báo cáo, sổ tay, công cụ tra tạp chí) từ nguồn công khai,
 *   - công cụ trong hệ thống ứng với giai đoạn,
 *   - tài liệu riêng của đơn vị, do quản trị khai ở cấu hình STAGE_READING_RESOURCES (mã chung không chứa nội dung riêng).
 */
import { STAGE_IDS, isStageId, type StageId } from "../personalization/types"
import { LIFECYCLE_STAGES } from "../project-lifecycle"
import { foldText } from "./normalize"
import { condense, explainMatch, isMeaningfulTopic, matchesTopic, type Match } from "./recommend"
import type { LitType, RankedPaper } from "./types"

export type GroupId = "overview" | "frontier" | "systematic" | "foundational" | "recent" | "measures" | "samemethod" | "design" | "method" | "advice" | "exemplars" | "venue" | "outlets"

export interface ReadingGroup {
  id: GroupId
  /** Câu gửi tới các nguồn. */
  text: string
  /** Phần chủ đề bài bắt buộc phải khớp. */
  core: string
  /** Chữ thêm vào để định hướng loại bài; không tính khi so khớp chủ đề. */
  extra?: string
  types?: LitType[]
  yearsBack?: number
  oaOnly?: boolean
  /** Tiêu đề hoặc tóm tắt phải có một trong các dấu hiệu này. */
  must?: RegExp
  order?: "cited"
  venue?: string
}

export interface Bilingual {
  vi: string
  en: string
}

export interface Guide {
  title: string
  url: string
  why: Bilingual
}

export interface ReadingPlan {
  stage: StageId
  questions: Bilingual[]
  groups: ReadingGroup[]
  guides: Guide[]
  tools: { alias: string; name: string }[]
}

export interface PlanInput {
  topic: string | null
  methods: { code: string; labelVi: string; labelEn: string }[]
  targetVenue?: string
  /** Truy vấn từ các cảnh báo thiết kế của dự án. */
  adviceQueries?: string[]
}

export function projectTopic(p: { name: string; keywords: string[]; question?: string }): string | null {
  const keywords = p.keywords.filter(isMeaningfulTopic).slice(0, 3)
  const text = condense(keywords.length ? keywords.join(" ") : p.question && isMeaningfulTopic(p.question) ? p.question : p.name)
  return isMeaningfulTopic(text) ? text : null
}

const q = (vi: string, en: string): Bilingual => ({ vi, en })
const g = (title: string, url: string, vi: string, en: string): Guide => ({ title, url, why: q(vi, en) })

const ZOTERO = g("Zotero: hướng dẫn bắt đầu", "https://www.zotero.org/support/quick_start_guide", "Lưu và quản lý tài liệu ngay từ đầu để không phải tìm lại.", "Store and organise sources from the start.")
const PRISMA = g("PRISMA", "https://www.prisma-statement.org/", "Chuẩn báo cáo tổng quan hệ thống: cần ghi lại gì khi tìm và sàng lọc bài.", "Reporting standard for systematic reviews: what to record while searching and screening.")
const COCHRANE = g("Cochrane Handbook", "https://training.cochrane.org/handbook", "Cách làm tổng quan hệ thống từng bước.", "Step-by-step method for systematic reviews.")
const EQUATOR = g("EQUATOR Network", "https://www.equator-network.org/", "Tìm chuẩn báo cáo đúng với loại nghiên cứu, đọc trước khi thu thập dữ liệu.", "Find the reporting guideline for your study type; read it before collecting data.")
const COSMIN = g("COSMIN", "https://www.cosmin.nl/", "Cách chọn và đánh giá công cụ đo.", "How to choose and appraise measurement instruments.")
const PREREG = g("COS: đăng ký trước nghiên cứu", "https://www.cos.io/initiatives/prereg", "Chốt giả thuyết và kế hoạch phân tích trước khi có dữ liệu.", "Fix hypotheses and the analysis plan before seeing data.")
const OARC = g("UCLA OARC Statistics", "https://stats.oarc.ucla.edu/", "Hướng dẫn chạy và đọc kết quả theo từng phương pháp, từng phần mềm.", "Worked examples by method and software.")
const JASP = g("JASP", "https://jasp-stats.org/", "Phần mềm thống kê miễn phí, có tài liệu học.", "Free statistics software with learning materials.")
const JARS = g("APA Journal Article Reporting Standards", "https://apastyle.apa.org/jars", "Mỗi phần của bài cần báo cáo những gì.", "What each section of an article should report.")
const PHRASE = g("Academic Phrasebank (University of Manchester)", "https://www.phrasebank.manchester.ac.uk/", "Mẫu câu học thuật tiếng Anh theo từng phần của bài.", "Academic English phrasing for each section.")
const OWL = g("Purdue OWL", "https://owl.purdue.edu/", "Hướng dẫn viết và trích dẫn.", "Writing and citation guidance.")
const TCS = g("Think. Check. Submit.", "https://thinkchecksubmit.org/", "Bảng kiểm để tránh tạp chí và hội thảo săn mồi.", "Checklist to avoid predatory journals and conferences.")
const DOAJ = g("DOAJ", "https://doaj.org/", "Danh mục tạp chí truy cập mở đã được xét chọn.", "Vetted directory of open access journals.")
const COPE = g("COPE", "https://publicationethics.org/", "Chuẩn đạo đức công bố: tác giả, trùng lặp, xung đột lợi ích.", "Publication ethics: authorship, overlap, conflicts of interest.")
const SCIMAGO = g("SCImago Journal Rank", "https://www.scimagojr.com/", "Tra hạng và lĩnh vực của tạp chí.", "Look up journal ranks and subject areas.")
const POLICY = g("Open policy finder (Jisc)", "https://openpolicyfinder.jisc.ac.uk/", "Chính sách tự lưu trữ và truy cập mở của tạp chí.", "Journal self-archiving and open access policies.")

const GUIDES: Record<StageId, Guide[]> = {
  explore: [ZOTERO, OWL],
  review: [PRISMA, COCHRANE, ZOTERO],
  design: [EQUATOR, COSMIN, PREREG],
  analyze: [OARC, JASP, EQUATOR],
  write: [JARS, PHRASE, OWL],
  publish: [TCS, DOAJ, SCIMAGO, POLICY, COPE],
}

const QUESTIONS: Record<StageId, Bilingual[]> = {
  explore: [
    q("Chủ đề này đang tranh luận điều gì, ai viết nhiều?", "What is debated in this topic, and who writes about it?"),
    q("Câu hỏi nào còn bỏ ngỏ mà bạn đủ dữ liệu và thời gian để trả lời?", "Which open question can you answer with your data and time?"),
  ],
  review: [
    q("Các nghiên cứu trước dùng khung lý thuyết, biến và thang đo nào?", "Which theories, variables and measures did earlier studies use?"),
    q("Kết quả nào mâu thuẫn nhau, vì sao?", "Which findings conflict, and why?"),
    q("Khoảng trống nào bài của bạn lấp được?", "Which gap will your study fill?"),
  ],
  design: [
    q("Công cụ đo nào đã được kiểm định trên đối tượng gần với bạn?", "Which instruments were validated on a population like yours?"),
    q("Nghiên cứu cùng phương pháp lấy mẫu ra sao, cỡ mẫu bao nhiêu?", "How did same-method studies sample, and how many?"),
  ],
  analyze: [
    q("Phương pháp đòi hỏi giả định gì, kiểm tra thế nào?", "What does the method assume, and how do you check it?"),
    q("Cần báo cáo chỉ số nào để người đọc tin kết quả?", "Which statistics must you report?"),
  ],
  write: [
    q("Bài tốt cùng chủ đề mở đầu, trình bày kết quả và bàn luận thế nào?", "How do good papers on this topic open, report and discuss?"),
    q("Bản thảo còn thiếu mục nào so với chuẩn báo cáo?", "What is missing against the reporting standard?"),
  ],
  publish: [
    q("Tạp chí đích gần đây đăng gì, bài của bạn đóng góp gì thêm cho họ?", "What has the target journal published lately, and what do you add?"),
    q("Tạp chí có đáng tin, phí và chính sách truy cập mở ra sao?", "Is the journal trustworthy; what are its fees and open access policy?"),
  ],
}

function paperGroups(stage: StageId, input: PlanInput): ReadingGroup[] {
  const topic = input.topic
  const about = (id: GroupId, extra = "", rest: Partial<ReadingGroup> = {}): ReadingGroup[] =>
    topic ? [{ id, text: extra ? `${topic} ${extra}` : topic, core: topic, ...(extra ? { extra } : {}), ...rest }] : []
  const methods = input.methods.slice(0, 2)
  const methodNames = methods.map((m) => m.labelEn).join(" ")

  switch (stage) {
    case "explore":
      return [...about("overview", "review", { types: ["review"], yearsBack: 6 }), ...about("frontier", "", { yearsBack: 2 })]
    case "review":
      return [
        ...about("systematic", "systematic review meta-analysis", { types: ["review"] }),
        ...about("foundational", "", { order: "cited" }),
        ...about("recent", "", { types: ["empirical"], yearsBack: 3 }),
      ]
    case "design":
      return [
        ...about("measures", "measurement scale validation questionnaire", { must: /scale|measur|questionnaire|instrument|validat|thang đo|bảng hỏi/i }),
        ...(methods.length ? about("samemethod", methodNames) : about("design", "research design sampling")),
      ]
    case "analyze": {
      const guides = methods.map((m, i): ReadingGroup => ({ id: i === 0 ? "method" : "samemethod", text: `${m.labelEn} guidelines tutorial`, core: m.labelEn, extra: "guidelines tutorial" }))
      const advice = (input.adviceQueries ?? []).slice(0, 1).map((text): ReadingGroup => ({ id: "advice", text, core: text }))
      const out = [...guides, ...advice]
      return out.length ? out.slice(0, 3) : [{ id: "method", text: "choosing statistical method for research data analysis", core: "statistical method data analysis" }]
    }
    case "write":
      return about("exemplars", "", { types: ["empirical", "review"], yearsBack: 3, oaOnly: true })
    case "publish": {
      const venue = input.targetVenue?.trim()
      return [...(venue ? about("venue", "", { yearsBack: 3, venue }) : []), ...about("outlets", "", { yearsBack: 2 })]
    }
  }
}

export function readingPlan(stage: StageId, input: PlanInput): ReadingPlan {
  return {
    stage,
    questions: QUESTIONS[stage],
    groups: paperGroups(stage, input),
    guides: GUIDES[stage],
    tools: LIFECYCLE_STAGES[STAGE_IDS.indexOf(stage)].tools.map((t) => ({ alias: t.alias, name: t.name })),
  }
}

export interface StageGroupResult {
  id: GroupId
  /** Câu đã dùng để tìm, cho người đọc biết nhóm này từ đâu ra. */
  query: string
  papers: (RankedPaper & { match?: Match })[]
}

/** Bản dịch bỏ các chữ định hướng loại bài, chỉ còn phần chủ đề. */
function withoutExtra(translated: string, group: ReadingGroup): string {
  const added = new Set((group.extra ?? "").toLowerCase().split(/\s+/).filter(Boolean))
  return translated.split(/\s+/).filter((w) => !added.has(w.toLowerCase())).join(" ")
}

function relevant(paper: RankedPaper, group: ReadingGroup, translated?: string): boolean {
  return matchesTopic(paper, group.core) || (!!translated && matchesTopic(paper, withoutExtra(translated, group)))
}

export function mergeGroups(
  results: { group: ReadingGroup; translated?: string; items: RankedPaper[] }[],
  excludeKeys: string[],
  perGroup = 4
): StageGroupResult[] {
  const seen = new Set(excludeKeys)
  const out: StageGroupResult[] = []
  for (const { group, translated, items } of results) {
    const venue = group.venue ? foldText(group.venue) : ""
    const papers = items
      .filter((p) => !seen.has(p.key))
      .filter((p) => relevant(p, group, translated))
      .filter((p) => !group.must || group.must.test(`${p.title} ${p.abstract ?? ""}`))
      .filter((p) => !venue || foldText(p.venue ?? "").includes(venue))
      .sort((a, b) => (group.order === "cited" ? (b.citationCount ?? 0) - (a.citationCount ?? 0) : b.score - a.score))
      .slice(0, perGroup)
      .map((p) => {
        const match = explainMatch(p, group.core) ?? (translated ? explainMatch(p, withoutExtra(translated, group)) : undefined)
        return match ? { ...p, match } : p
      })
    papers.forEach((p) => seen.add(p.key))
    if (papers.length) out.push({ id: group.id, query: group.text, papers })
  }
  return out
}

export interface InstanceResource {
  stage: StageId
  title: string
  url: string
  note?: string
}

export function parseInstanceResources(raw: string): InstanceResource[] {
  let list: unknown
  try {
    list = JSON.parse(raw || "[]")
  } catch {
    return []
  }
  if (!Array.isArray(list)) return []
  const out: InstanceResource[] = []
  for (const x of list.slice(0, 100)) {
    const r = (x && typeof x === "object" ? x : {}) as Record<string, unknown>
    const title = typeof r.title === "string" ? r.title.trim().slice(0, 200) : ""
    const url = typeof r.url === "string" ? r.url.trim().slice(0, 500) : ""
    const note = typeof r.note === "string" ? r.note.trim().slice(0, 300) : ""
    if (!isStageId(r.stage) || !title || !/^https?:\/\/[^\s]+$/i.test(url)) continue
    out.push({ stage: r.stage, title, url, ...(note ? { note } : {}) })
  }
  return out
}
