import { NextResponse, type NextRequest } from "next/server";
import { isPropertyUrlKey } from "./lib/property-url";

export function proxy(request: NextRequest) {
  const headers = new Headers(request.headers);
  const path = request.nextUrl.pathname.split("/").filter(Boolean);
  const key = path.length === 2 && path[0] === "p" ? path[1] : path.join("/");
  headers.set("x-property-404-slug", isPropertyUrlKey(key) ? key : "");
  return NextResponse.next({ request: { headers } });
}

export const config = {
  matcher: [
    "/:slug([a-z0-9-]{1,110})",
    "/p/:slug([a-z0-9-]{1,110})",
    "/:details([a-z]+-de-(?:vanzare|inchiriat)[a-z0-9-]*)/:address([a-z0-9-]{1,110})",
  ],
};
