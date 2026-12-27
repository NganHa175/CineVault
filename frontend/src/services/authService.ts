import { apiClient } from "./apiClient";
import type { User } from "@/types";

export interface AuthResponse {
  message: string;
  accessToken: string;
  user: User;
  isNewUser?: boolean;
}

export async function loginApi(
  email: string,
  password: string,
): Promise<AuthResponse> {
  const { data } = await apiClient.post<AuthResponse>("/auth/login", {
    email,
    password,
  });
  return data;
}

export async function registerApi(
  name: string,
  email: string,
  password: string,
): Promise<AuthResponse> {
  const { data } = await apiClient.post<AuthResponse>("/auth/register", {
    name,
    email,
    password,
  });
  return data;
}

export async function googleLoginApi(input: {
  credential?: string;
  accessToken?: string;
}): Promise<AuthResponse> {
  const { data } = await apiClient.post<AuthResponse>("/auth/google", input);
  return data;
}

export async function getMeApi(): Promise<User> {
  const { data } = await apiClient.get<User>("/auth/me");
  return data;
}

export async function updateProfileApi(input: {
  name?: string;
  avatarUrl?: string;
}): Promise<User> {
  const { data } = await apiClient.patch<{ message: string; user: User }>(
    "/auth/profile",
    input,
  );
  return data.user;
}

export async function changePasswordApi(input: {
  currentPassword: string;
  newPassword: string;
}): Promise<{ message: string }> {
  const { data } = await apiClient.post<{ message: string }>(
    "/auth/change-password",
    input,
  );
  return data;
}

export async function forgotPasswordApi(
  email: string,
): Promise<{ message: string; devResetToken?: string }> {
  const { data } = await apiClient.post<{
    message: string;
    devResetToken?: string;
  }>("/auth/forgot-password", { email });
  return data;
}

export async function resetPasswordApi(input: {
  token: string;
  newPassword: string;
}): Promise<{ message: string }> {
  const { data } = await apiClient.post<{ message: string }>(
    "/auth/reset-password",
    input,
  );
  return data;
}
