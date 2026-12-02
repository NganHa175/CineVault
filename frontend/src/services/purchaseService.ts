import { MOCK_CONTENT_ACCESS } from "@/mocks/collections";
import type { ContentAccess } from "@/types";

/** Cac quyen truy cap noi dung con han theo user. TODO.API: GET /access?userId= */
export async function getAccessList(userId: string): Promise<ContentAccess[]> {
  const now = Date.now();
  return MOCK_CONTENT_ACCESS.filter(
    (a) => a.userId === userId && new Date(a.expiresAt).getTime() > now
  );
}