import { NextResponse } from "next/server";
import { ZodError } from "zod";

import { getCurrentUser } from "@/lib/auth/session";
import type { SafeUser } from "@/lib/auth/user";

export const runtime = "nodejs";

type MeSuccessResponse = Readonly<{
  user: SafeUser;
}>;

type MeErrorResponse = Readonly<{
  error: string;
}>;

export async function GET(): Promise<NextResponse<MeSuccessResponse | MeErrorResponse>> {
  let user: SafeUser | null;

  try {
    user = await getCurrentUser();
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json(
        {
          error: "Auth session configuration is invalid.",
        },
        { status: 500 },
      );
    }

    throw error;
  }

  if (!user) {
    return NextResponse.json(
      {
        error: "Authentication is required.",
      },
      { status: 401 },
    );
  }

  return NextResponse.json({
    user,
  });
}
