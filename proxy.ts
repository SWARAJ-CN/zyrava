import { createHmac } from "node:crypto";
import { isIP } from "node:net";
import { NextResponse, type NextRequest } from "next/server";

// Only the hosting proxy can supply an address for signed API rate limits.
export function proxy(request: NextRequest) {
  const headers = new Headers(request.headers);
  headers.delete("x-zyrava-session-ip");
  const secret = process.env.SIGNIN_IP_SECRET;
  const ip = headers.get("x-vercel-forwarded-for")?.trim();
  if (process.env.VERCEL === "1" && secret && ip && isIP(ip)) {
    const payload = Date.now() + "|" + ip;
    const signature = createHmac("sha256", secret).update(payload).digest("hex");
    headers.set("x-zyrava-session-ip", payload + "|" + signature);
  }
  return NextResponse.next({ request: { headers } });
}

export const config = {
  matcher: [
    "/api/auth/csrf", "/api/appearance", "/api/music/identify",
    "/api/auth/login", "/api/auth/register", "/api/auth/social", "/api/auth/refresh",
    "/api/auth/devices/current/activity", "/api/auth/forgot-password/:path*",
  ],
};
