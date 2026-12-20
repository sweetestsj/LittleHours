import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { desc } from "drizzle-orm";
import { LittleHoursApp } from "@/components/littlehours-app";
import { getDb } from "@/db";
import { children } from "@/db/schema";
import { seedDatabase } from "@/db/seed";
import { calculateAgeInMonths, formatAgeLabel } from "@/lib/age";
import {
  getConfiguredPasscode,
  SESSION_COOKIE_NAME,
  verifySessionToken,
} from "@/lib/auth";
import type { ChildProfileView } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const passcode = getConfiguredPasscode();
  if (passcode !== null) {
    const cookieStore = await cookies();
    const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    if (!(await verifySessionToken(token, passcode))) {
      redirect("/unlock");
    }
  }

  const db = getDb();
  let activeChild = db
    .select()
    .from(children)
    .orderBy(desc(children.isDefault), children.id)
    .limit(1)
    .get();

  if (!activeChild) {
    seedDatabase(db);
    activeChild = db
      .select()
      .from(children)
      .orderBy(desc(children.isDefault), children.id)
      .limit(1)
      .get();
  }

  const initialChild: ChildProfileView | null = activeChild
    ? (() => {
        const ageMonths = calculateAgeInMonths(activeChild.birthdate);
        return {
          id: activeChild.id,
          name: activeChild.name,
          birthdate: activeChild.birthdate,
          ageMonths,
          ageLabel: formatAgeLabel(ageMonths),
          notes: activeChild.notes,
        };
      })()
    : null;

  return <LittleHoursApp initialChild={initialChild} />;
}
