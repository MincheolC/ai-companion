import { compare } from "bcryptjs";
import { NextResponse } from "next/server";
import { ZodError } from "zod";

import { parseLoginRequest } from "@/lib/auth/credentials";
import { setSessionCookie } from "@/lib/auth/session";
import { toSafeUser, type SafeUser } from "@/lib/auth/user";
import { prisma } from "@/lib/db/prisma";
import {
  DEFAULT_POST_LOGIN_PATH,
  getSafePostLoginPath,
} from "@/lib/navigation/safe-redirect";

export const runtime = "nodejs";

type LoginSuccessResponse = Readonly<{
  user: SafeUser;
}>;

type LoginErrorResponse = Readonly<{
  error: string;
}>;

type LoginResponseMode = "json" | "redirect";

type LoginSubmission = Readonly<{
  credentials: ReturnType<typeof parseLoginRequest>;
  nextPath: string;
  responseMode: LoginResponseMode;
}>;

const INVALID_CREDENTIALS_MESSAGE = "Invalid email or password.";
const INVALID_PAYLOAD_MESSAGE = "Login payload is invalid.";

class InvalidLoginSubmissionError extends Error {
  constructor(
    readonly responseMode: LoginResponseMode,
    readonly nextPath: string,
  ) {
    super(INVALID_PAYLOAD_MESSAGE);
  }
}

export async function POST(
  request: Request,
): Promise<NextResponse<LoginSuccessResponse | LoginErrorResponse> | NextResponse> {
  let submission: LoginSubmission;

  try {
    submission = await readLoginSubmission(request);
  } catch (error) {
    if (error instanceof InvalidLoginSubmissionError) {
      return invalidPayloadResponse(request, error.responseMode, error.nextPath);
    }

    if (error instanceof ZodError || error instanceof SyntaxError) {
      return invalidPayloadResponse(request, "json", DEFAULT_POST_LOGIN_PATH);
    }

    throw error;
  }

  const user = await prisma.user.findUnique({
    where: { email: submission.credentials.email },
    select: {
      id: true,
      email: true,
      name: true,
      passwordHash: true,
    },
  });

  if (!user) {
    return invalidCredentialsResponse(request, submission.responseMode, submission.nextPath);
  }

  const passwordMatches = await compare(submission.credentials.password, user.passwordHash);

  if (!passwordMatches) {
    return invalidCredentialsResponse(request, submission.responseMode, submission.nextPath);
  }

  const safeUser = toSafeUser(user);

  try {
    await setSessionCookie(safeUser);
  } catch (error) {
    if (error instanceof ZodError) {
      if (submission.responseMode === "redirect") {
        return loginRedirectResponse(request, "auth-config", submission.nextPath);
      }

      return NextResponse.json(
        {
          error: "Auth session configuration is invalid.",
        },
        { status: 500 },
      );
    }

    throw error;
  }

  if (submission.responseMode === "redirect") {
    return NextResponse.redirect(new URL(submission.nextPath, request.url), 303);
  }

  return NextResponse.json({
    user: safeUser,
  });
}

async function readLoginSubmission(request: Request): Promise<LoginSubmission> {
  if (isFormRequest(request)) {
    const formData = await request.formData();
    const nextPath = getSafePostLoginPath(readFormString(formData.get("next")));

    try {
      return {
        credentials: parseLoginRequest({
          email: formData.get("email"),
          password: formData.get("password"),
        }),
        nextPath,
        responseMode: "redirect",
      };
    } catch {
      throw new InvalidLoginSubmissionError("redirect", nextPath);
    }
  }

  if (!isJsonRequest(request)) {
    throw new InvalidLoginSubmissionError("json", DEFAULT_POST_LOGIN_PATH);
  }

  try {
    return {
      credentials: parseLoginRequest(await request.json()),
      nextPath: DEFAULT_POST_LOGIN_PATH,
      responseMode: "json",
    };
  } catch {
    throw new InvalidLoginSubmissionError("json", DEFAULT_POST_LOGIN_PATH);
  }
}

function invalidPayloadResponse(
  request: Request,
  responseMode: LoginResponseMode,
  nextPath: string,
): NextResponse<LoginErrorResponse> | NextResponse {
  if (responseMode === "redirect") {
    return loginRedirectResponse(request, "invalid-payload", nextPath);
  }

  return NextResponse.json(
    {
      error: INVALID_PAYLOAD_MESSAGE,
    },
    { status: 400 },
  );
}

function invalidCredentialsResponse(
  request: Request,
  responseMode: LoginResponseMode,
  nextPath: string,
): NextResponse<LoginErrorResponse> | NextResponse {
  if (responseMode === "redirect") {
    return loginRedirectResponse(request, "invalid-credentials", nextPath);
  }

  return NextResponse.json(
    {
      error: INVALID_CREDENTIALS_MESSAGE,
    },
    { status: 401 },
  );
}

function loginRedirectResponse(request: Request, errorCode: string, nextPath: string): NextResponse {
  const redirectUrl = new URL("/login", request.url);
  redirectUrl.searchParams.set("error", errorCode);
  redirectUrl.searchParams.set("next", nextPath);

  return NextResponse.redirect(redirectUrl, 303);
}

function isFormRequest(request: Request): boolean {
  const contentType = request.headers.get("content-type") ?? "";

  return (
    contentType.includes("application/x-www-form-urlencoded") ||
    contentType.includes("multipart/form-data")
  );
}

function isJsonRequest(request: Request): boolean {
  const contentType = request.headers.get("content-type") ?? "";

  return contentType.includes("application/json");
}

function readFormString(value: FormDataEntryValue | null): string | null {
  return typeof value === "string" ? value : null;
}
