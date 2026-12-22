// Gated developer guide — fragment endpoint only.
// The standalone page was retired; all dev content now lives in /huong-dan.html#cho-dev,
// which lazy-loads this endpoint with ?embed=1. A direct hit (no ?embed) redirects there.
// Only users signed in with an NEU email (…@neu.edu.vn) may read the fragment.
// Mirrors the getToken() pattern used in middleware.ts / backend mounted-apps.ts.
import { NextRequest, NextResponse } from "next/server"
import { getToken } from "next-auth/jwt"
import { getSessionCookies, sessionRequest } from "@/lib/portal-cookies"
import { DEV_FRAGMENT, buildGateFragment } from "./content"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** True only for NEU accounts: e.g. name@neu.edu.vn, name@st.neu.edu.vn, name@sub.neu.edu.vn */
function isNeuEmail(email?: string | null): boolean {
  if (!email) return false
  return /@([a-z0-9-]+\.)*neu\.edu\.vn$/i.test(email.trim().toLowerCase())
}

export async function GET(req: NextRequest) {
  const basePath = (process.env.NEXT_PUBLIC_BASE_PATH || "").replace(/\/+$/, "")

  // Only ?embed=1 is served here (the injectable fragment for /huong-dan.html#cho-dev).
  // A direct visit to /dev-guide has no standalone page anymore → send it to the unified guide.
  // (Redirect first, before any token work — a direct hit never needs the auth check.)
  // Use a path-relative Location (RFC 7231): behind the reverse proxy req.nextUrl.origin
  // resolves to the internal bind address (0.0.0.0:3000), so an absolute URL would break.
  const embed = req.nextUrl.searchParams.get("embed") === "1"
  if (!embed) {
    return new NextResponse(null, {
      status: 307,
      headers: { location: `${basePath}/huong-dan.html#cho-dev`, "cache-control": "no-store" },
    })
  }

  const secureCookie = req.nextUrl.protocol === "https:"
  const secret = process.env.NEXTAUTH_SECRET || "change-me-in-admin"

  let email: string | undefined
  try {
    // Only decode a token if a session cookie is present (matches middleware perf guard).
    const sessionCookies = getSessionCookies(req.headers.get("cookie"))
    if (sessionCookies.length > 0) {
      const token = await getToken({ req: sessionRequest(req.headers, sessionCookies), secret, secureCookie })
      email = (token as { email?: string } | null)?.email ?? undefined
    }
  } catch {
    email = undefined
  }

  if (!isNeuEmail(email)) {
    const loginUrl = `${basePath}/login?callbackUrl=${encodeURIComponent(`${basePath}/huong-dan.html?aud=dev`)}`
    return new NextResponse(buildGateFragment(loginUrl, !!email), {
      status: 403,
      headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" },
    })
  }

  return new NextResponse(DEV_FRAGMENT, {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "private, no-store",
      "x-robots-tag": "noindex",
    },
  })
}
