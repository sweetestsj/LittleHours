import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { getDb } from "@/db";
import { activities } from "@/db/schema";

export const dynamic = "force-dynamic";

export async function GET(): Promise<NextResponse> {
  try {
    const db = getDb();
    db.select({ count: sql<number>`count(*)` })
      .from(activities)
      .get();

    return NextResponse.json(
      {
        status: "ok",
        db: "connected",
        version: "0.1.0",
        commit: process.env.GIT_SHA || "dev",
        timestamp: new Date().toISOString(),
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("[GET /api/health]", error);
    return NextResponse.json(
      {
        status: "error",
        db: "disconnected",
      },
      { status: 503 }
    );
  }
}
