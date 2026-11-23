import type { User } from "../types/api";
import { apiRequest, authRequest, guestRequest } from "./http";

export async function guestLogin(): Promise<User> {
  const result = await guestRequest<{ user: User }>();
  return result.user;
}
export async function signIn(email: string, password: string): Promise<User> {
  const result = await authRequest<{ user: User }>("/sign-in/email", { method: "POST", data: { email, password } });
  return result.user;
}
export async function signUp(name: string, email: string, password: string): Promise<User> {
  const result = await authRequest<{ user: User }>("/sign-up/email", { method: "POST", data: { name, email, password } });
  return result.user;
}
export async function currentUser(): Promise<User> { return apiRequest<User>("/auth/me"); }
export async function signOut(): Promise<void> { await authRequest<unknown>("/sign-out", { method: "POST" }); }
