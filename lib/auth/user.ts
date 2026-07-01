export type SafeUser = Readonly<{
  id: string;
  email: string;
  name: string | null;
}>;

type UserForResponse = Readonly<{
  id: string;
  email: string;
  name: string | null;
}> &
  Readonly<Record<string, unknown>>;

export function toSafeUser(user: UserForResponse): SafeUser {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
  };
}
