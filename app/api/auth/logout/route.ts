import { NextResponse } from "next/server";

import { clearSessionCookie } from "@/lib/auth/session";

export const runtime = "nodejs";

type LogoutResponse = Readonly<{
  ok: true;
}>;

export async function POST(): Promise<NextResponse<LogoutResponse>> {
  await clearSessionCookie();

  return NextResponse.json({
    ok: true,
  });
}
