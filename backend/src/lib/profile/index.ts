/** Điểm vào chung của mô-đun hồ sơ nghiên cứu (mảng P) cho các nơi khác dùng. */
export { getResearchProfile, saveDeclaredPatch, buildResearchProfile } from "./store"
export { profileToPersonalFields, declaredInterests, splitTopics, inferRole } from "./personal"
export { CATALOG_FIELDS, CATALOG_SECTIONS, completeness, validateDeclared, getCatalogForClient } from "./catalog"
export { syncUserProfile, syncUserProfileInBackground, syncAllProfiles, startProfileSyncJob } from "./sync"
export type { ResearchProfile, ImportedProfile, DeclaredProfile, Completeness, ProfileRole } from "./types"
