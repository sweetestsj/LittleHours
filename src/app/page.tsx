import { desc } from "drizzle-orm";
import { LittleHoursApp } from "@/components/littlehours-app";
import { getDb } from "@/db";
import { children } from "@/db/schema";
import { seedDatabase } from "@/db/seed";
import { calculateAgeInMonths, formatAgeLabel } from "@/lib/age";
import type { ChildProfileView } from "@/lib/types";

export const dynamic = "force-dynamic";

export default function HomePage() {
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
