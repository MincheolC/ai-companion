import { z } from "zod";

export const loginRequestSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, "이메일을 입력해 주세요.")
    .email("올바른 이메일을 입력해 주세요.")
    .transform((value) => value.toLowerCase()),
  password: z.string().min(1, "비밀번호를 입력해 주세요.").max(256),
});

export type LoginRequest = z.infer<typeof loginRequestSchema>;

export function parseLoginRequest(payload: unknown): LoginRequest {
  return loginRequestSchema.parse(payload);
}
