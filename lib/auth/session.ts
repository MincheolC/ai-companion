import { cookies } from "next/headers";
import { jwtVerify, SignJWT } from "jose";
import { z } from "zod";

import { readAuthEnv } from "@/lib/env";
import { toSafeUser, type SafeUser } from "@/lib/auth/user";

export const SESSION_COOKIE_NAME = "ai_companion_session";
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7;

const JWT_ALGORITHM = "HS256";

const sessionPayloadSchema = z.object({
  sub: z.string().min(1),
  email: z.string().email(),
  name: z.string().nullable(),
});

export type SessionPayload = z.infer<typeof sessionPayloadSchema>;

type SessionCookieOptions = Readonly<{
  httpOnly: true;
  sameSite: "lax";
  secure: boolean;
  path: "/";
  maxAge: typeof SESSION_MAX_AGE_SECONDS;
}>;

export function getSessionCookieOptions(): SessionCookieOptions {
  return {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  };
}

export async function signSessionToken(
  user: SafeUser,
  secret = readAuthEnv().AUTH_SECRET,
): Promise<string> {
  return new SignJWT({
    email: user.email,
    name: user.name,
  })
    .setProtectedHeader({ alg: JWT_ALGORITHM })
    .setSubject(user.id)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_MAX_AGE_SECONDS}s`)
    .sign(encodeSecret(secret));
}

export async function verifySessionToken(
  token: string,
  secret = readAuthEnv().AUTH_SECRET,
): Promise<SessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, encodeSecret(secret), {
      algorithms: [JWT_ALGORITHM],
    });
    const parsed = sessionPayloadSchema.safeParse(payload);

    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export async function setSessionCookie(user: SafeUser): Promise<void> {
  const token = await signSessionToken(user);
  const cookieStore = await cookies();

  cookieStore.set(SESSION_COOKIE_NAME, token, getSessionCookieOptions());
}

export async function clearSessionCookie(): Promise<void> {
  const cookieStore = await cookies();

  cookieStore.delete(SESSION_COOKIE_NAME);
}

export async function readSessionPayload(): Promise<SessionPayload | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;

  return token ? verifySessionToken(token) : null;
}

export async function getCurrentUser(): Promise<SafeUser | null> {
  const payload = await readSessionPayload();

  if (!payload) {
    return null;
  }

  const { prisma } = await import("@/lib/db/prisma");
  const user = await prisma.user.findUnique({
    where: { id: payload.sub },
    select: {
      id: true,
      email: true,
      name: true,
    },
  });

  return user ? toSafeUser(user) : null;
}

function encodeSecret(secret: string): Uint8Array {
  return new TextEncoder().encode(secret);
}
