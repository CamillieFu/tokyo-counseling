import { NextResponse, type NextRequest } from "next/server";
import { contentSecurityPolicy, newNonce } from "./app/_http/security-headers";

// Every page gets its own nonce; Next.js reads it from the request's CSP and stamps its scripts.
export function proxy(request: NextRequest) {
  const policy = contentSecurityPolicy(newNonce(), { dev: process.env.NODE_ENV === "development" });
  const headers = new Headers(request.headers);
  headers.set("Content-Security-Policy", policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", policy);
  return response;
}

export const config = {
  matcher: [
    {
      // Everything but static files and prefetches; a 404 under any path still gets the policy.
      source: "/((?!_next/static/|_next/image/|icon\\.svg$|apple-icon\\.png$).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
