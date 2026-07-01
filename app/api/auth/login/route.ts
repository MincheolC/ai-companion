import { compare } from "bcryptjs";
import { NextResponse } from "next/server";
import { ZodError } from "zod";

import { parseLoginRequest } from "@/lib/auth/credentials";
import { setSessionCookie } from "@/lib/auth/session";
import { toSafeUser, type SafeUser } from "@/lib/auth/user";
import { prisma } from "@/lib/db/prisma";

export const runtime = "nodejs";

type LoginSuccessResponse = Readonly<{
  user: SafeUser;
}>;

type LoginErrorResponse = Readonly<{
  error: string;
}>;

const INVALID_CREDENTIALS_MESSAGE = "Invalid email or password.";

export async function POST(
  request: Request,
): Promise<NextResponse<LoginSuccessResponse | LoginErrorResponse>> {
  let credentials: ReturnType<typeof parseLoginRequest>;

  try {
    credentials = parseLoginRequest(await request.json());
  } catch (error) {
    if (error instanceof ZodError || error instanceof SyntaxError) {
      return NextResponse.json(
        {
          error: "Login payload is invalid.",
        },
        { status: 400 },
      );
    }

    throw error;
  }

  const user = await prisma.user.findUnique({
    where: { email: credentials.email },
    select: {
      id: true,
      email: true,
      name: true,
      passwordHash: true,
    },
  });

  if (!user) {
    return invalidCredentialsResponse();
  }

  const passwordMatches = await compare(credentials.password, user.passwordHash);

  if (!passwordMatches) {
    return invalidCredentialsResponse();
  }

  const safeUser = toSafeUser(user);

  try {
    await setSessionCookie(safeUser);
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

  return NextResponse.json({
    user: safeUser,
  });
}

function invalidCredentialsResponse(): NextResponse<LoginErrorResponse> {
  return NextResponse.json(
    {
      error: INVALID_CREDENTIALS_MESSAGE,
    },
    { status: 401 },
  );
}
