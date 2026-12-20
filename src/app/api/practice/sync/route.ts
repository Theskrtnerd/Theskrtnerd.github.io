import type { NextRequest } from "next/server";
import { api } from "@/lib/practice-api";
import { syncPractice } from "@/lib/practice-sync";

export function POST(request: NextRequest) {
  return api(request, syncPractice);
}

export function GET(request: NextRequest) {
  return api(request, syncPractice, "cron");
}
