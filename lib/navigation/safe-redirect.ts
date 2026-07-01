export const DEFAULT_POST_LOGIN_PATH = "/voice-chat";

const INTERNAL_URL_BASE = "http://ai-companion.local";

export function getSafePostLoginPath(
  value: string | readonly string[] | null | undefined,
  fallback = DEFAULT_POST_LOGIN_PATH,
): string {
  const candidate = Array.isArray(value) ? value[0] : value;

  if (!candidate || !candidate.startsWith("/") || candidate.startsWith("//")) {
    return fallback;
  }

  if (candidate.includes("\\")) {
    return fallback;
  }

  try {
    const parsed = new URL(candidate, INTERNAL_URL_BASE);

    if (parsed.origin !== INTERNAL_URL_BASE) {
      return fallback;
    }

    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}
