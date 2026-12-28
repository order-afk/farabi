import { randomBytes } from "node:crypto";
import { STUDENT_CARD_PREFIX } from "@farabi/shared";
import { libraryCards, type FarabiDatabase } from "../../db/index";

/** Gives the student an `frb_card_` card, as versions before 2.4.0 made them. Returns its token. */
export async function insertOlderCard(
  db: FarabiDatabase,
  owner: { schoolId: string; studentId: string },
): Promise<string> {
  const cardToken = `${STUDENT_CARD_PREFIX}${randomBytes(24).toString("base64url")}`;
  await db.insert(libraryCards).values({ ...owner, cardToken });
  return cardToken;
}
