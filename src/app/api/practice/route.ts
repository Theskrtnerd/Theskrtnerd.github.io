import type { NextRequest } from "next/server";
import { api } from "@/lib/practice-api";
import { practice } from "@/lib/practice";

export function GET(request: NextRequest) {
  return api(request, async () => {
    const { tracks, stats, sessions } = await practice();
    return { tracks, stats, sessions };
  });
}
