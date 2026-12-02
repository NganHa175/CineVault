import { MOCK_USERS, USER_BY_STATE } from "@/mocks/users";
import type { MockUserState, User } from "@/types";

/** Lay user mock theo trang thai dev switcher (spec muc 2). TODO.API: GET /auth/me */
export async function getUserByMockState(state: MockUserState): Promise<User | null> {
  return USER_BY_STATE[state] ?? null;
}

/** Tra cuu user bat ky. TODO.API: GET /users/:id */
export async function getProfile(userId: string): Promise<User | null> {
  return MOCK_USERS.find((u) => u.id === userId) ?? null;
}