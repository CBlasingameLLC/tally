import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../../db/db";
import type { Repeat } from "../../db/models";
import { nextOccurrence, startOfDay } from "../../lib/reminders";

/** Most times one tab can catch up in one go: about a year of weekly ones, for
 *  an app that hasn't been opened in a while. */
const MAX_CATCH_UP = 60;

export function useRepeatsForPerson(personId: number | undefined): Repeat[] | undefined {
  return useLiveQuery(
    () =>
      personId === undefined
        ? []
        : db.repeats.where("personId").equals(personId).sortBy("nextAt"),
    [personId],
  );
}

/** Set up a repeating tab. If the first one is today or earlier it goes on the
 *  tab right away. */
export async function addRepeat(
  input: Omit<Repeat, "id" | "nextAt" | "anchorDay" | "createdAt"> & { startsOn: number },
): Promise<number> {
  const { startsOn, ...rest } = input;
  const nextAt = startOfDay(startsOn);
  const id = await db.repeats.add({
    ...rest,
    nextAt,
    anchorDay: new Date(nextAt).getDate(),
    createdAt: Date.now(),
  });
  await postDueRepeats();
  return id;
}

/** Stop a repeating tab. What it already put on the tab stays. */
export async function deleteRepeat(id: number): Promise<void> {
  await db.repeats.delete(id);
}

/** Short and dated, so twelve months of rent can be told apart. */
function label(repeat: Repeat, at: number): string {
  const day = new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return `${repeat.description} (${day})`;
}

/**
 * Put everything that's come due on the tab, once per occurrence. The app
 * can't run in the background, so this catches up whenever it's opened. The
 * debts and the new date are saved together, so running it twice (or being
 * closed halfway) can't charge anyone twice.
 */
export async function postDueRepeats(now: number = Date.now()): Promise<number> {
  return db.transaction("rw", db.repeats, db.debts, async () => {
    let posted = 0;
    for (const repeat of await db.repeats.where("nextAt").belowOrEqual(now).toArray()) {
      let { nextAt } = repeat;
      for (let i = 0; i < MAX_CATCH_UP && nextAt <= now; i++) {
        await db.debts.add({
          personId: repeat.personId,
          direction: repeat.direction,
          principalCents: repeat.amountCents,
          currency: repeat.currency,
          description: label(repeat, nextAt),
          interestType: "none",
          openedAt: nextAt,
          status: "open",
          createdAt: now,
        });
        posted += 1;
        nextAt = nextOccurrence(nextAt, repeat.every, repeat.anchorDay)!;
      }
      await db.repeats.update(repeat.id!, { nextAt });
    }
    return posted;
  });
}
