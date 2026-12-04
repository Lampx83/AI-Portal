import type { LitSource, LitSourceId } from "../types"
import { arxivSource } from "./arxiv"
import { coreSource } from "./core"
import { crossrefSource } from "./crossref"
import { europepmcSource } from "./europepmc"
import { librarySource } from "./library"
import { openalexSource } from "./openalex"
import { semanticScholarSource } from "./semanticscholar"
import { storeSource } from "./store"

/** Thứ tự hiển thị mặc định. */
export const ALL_SOURCES: LitSource[] = [storeSource, openalexSource, crossrefSource, europepmcSource, arxivSource, semanticScholarSource, coreSource, librarySource]

export function getSource(id: LitSourceId): LitSource | undefined {
  return ALL_SOURCES.find((s) => s.id === id)
}
