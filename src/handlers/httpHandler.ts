import { getSheet, updateRow } from "../lib/sheet";
import { getUser, getGoogleUser, getGoogleUserSafe } from "../lib/user";
import {
  parseFormUrlEncoded,
  sendEmail,
  renderTemplate,
  errorHandler,
} from "../lib/utils";
import { verifyToken } from "../lib/auth";
import { rejectDuplicateRequests } from "../lib/approval";
import { ADMIN_MAIL, LEADERS_GROUP } from "../config";

class OrgUnitPathError extends Error {
  constructor(userEmail: string, orgUnitPath: string) {
    super(`Użytkownik '${userEmail}' nie jest w jednostce ${orgUnitPath}`);
    this.name = "OrgUnitPathError";
  }
}

/**
 * Handles the POST request
 */
export function doPost({ postData }: GoogleAppsScript.Events.DoPost) {
  console.info("[doPost] Received POST request");
  console.log(`[doPost] Data: ${JSON.stringify(postData)}`);
  let token, userMail;
  try {
    let { token, userMail } = parseFormData(postData.contents);
    const superiorMail = parseSuperiorToken(token);

    // Check if user exists
    const googleUser = getGoogleUserSafe(userMail);
    let confirmedEmail: string;

    if (googleUser) {
      confirmExistingUser(googleUser, superiorMail);
      console.log(
        `[doPost] Confirming directory user ${userMail} by ${superiorMail}`
      );
      confirmedEmail = googleUser.primaryEmail!;
    } else {
      const sheetUser = getUser(userMail);
      confirmNewUser(sheetUser, superiorMail);
      console.log(`[doPost] Confirming user ${userMail} by ${superiorMail}`);
      confirmedEmail = sheetUser.primaryEmail;
    }

    const title = `Potwierdzenie konta ${confirmedEmail}`;
    return renderTemplate("superiorConfirmed", { mail: confirmedEmail }, title);
  } catch (err) {
    const isOrgUnitPathError = err instanceof OrgUnitPathError;
    return htmlErrorHandler(err as Error, {
      context: {
        err,
        userMail,
      },
      func: "superiorConfirm",
      isOrgUnitPathError,
    });
  }
}

function parseFormData(data: string) {
  const form = parseFormUrlEncoded(data);
  const token = form.credential;
  if (!token) {
    throw new Error("No token provided");
  }
  if (!form.state) {
    throw new Error("No state provided");
  }
  const userMail = form.state;
  return { token, userMail };
}

function parseSuperiorToken(token: string) {
  const payload: any = verifyToken(token);
  if (!payload) {
    throw new Error("Niepoprawny token uwierzytelniający");
  }
  const superiorUserId = payload["sub"];
  const superiorUser = getGoogleUser(superiorUserId);
  if (!superiorUser.primaryEmail) {
    throw new Error("superiorUser primaryEmail is undefined");
  }
  if (superiorUser.orgUnitPath != LEADERS_GROUP) {
    throw new OrgUnitPathError(superiorUser.primaryEmail, LEADERS_GROUP);
  }
  return superiorUser.primaryEmail;
}

const REAPPLY_HINT =
  "Jeśli konto jest nadal potrzebne, poproś tę osobę o ponowne wypełnienie formularza. Dostaniesz wtedy nowego maila z prośbą o potwierdzenie.";

/**
 * Explains to the superior, in plain Polish, why a request can't be confirmed.
 * The reader may not know the account creation procedure or the sheet statuses.
 */
function describeNotPendingRequest(mail: string, status: string): string {
  switch (status) {
    case "Odmówiono":
      return `Wniosek o konto ${mail} został już zamknięty bez założenia konta. Mogło się tak stać, bo nikt go nie potwierdził w ciągu 7 dni, wybrany adres był zajęty, administrator go odrzucił albo ta sama osoba wysłała formularz jeszcze raz. ${REAPPLY_HINT}`;
    case "Usunięto":
      return `Konto ${mail} zostało założone, ale później je usunięto, bo nikt się na nie nie zalogował w ciągu tygodnia od założenia. ${REAPPLY_HINT}`;
    case "Zatwierdzono":
      // The Directory account doesn't exist here, so creation likely failed; admins get notified
      return `Wniosek o konto ${mail} został już zatwierdzony, nie trzeba go ponownie potwierdzać. Jeśli ta osoba nie dostała jeszcze danych do logowania, administrator już o tym wie i się tym zajmie.`;
    default:
      return `Wniosek o konto ${mail} jest w stanie, w którym nie da się go potwierdzić (${
        status || "brak statusu"
      }). ${REAPPLY_HINT}`;
  }
}

function confirmNewUser(user: { [key: string]: any }, superiorEmail: string) {
  const sheet = getSheet();
  const { rowNumber, primaryEmail, status } = user;

  // Clicking the link again must not reset the confirmation timestamp
  if (status === "Oczekiwanie na admina") {
    console.log(
      `[confirmNewUser] Request ${primaryEmail} (row ${rowNumber}) already confirmed, nothing to do`
    );
    return;
  }
  // Don't revive rejected, deleted or already approved requests
  if (status !== "Oczekiwanie na opiekuna") {
    throw new Error(describeNotPendingRequest(primaryEmail, status));
  }

  const link = SpreadsheetApp.getActiveSpreadsheet().getUrl();
  updateRow(sheet, rowNumber, {
    timestamp: new Date(),
    superiorResponse: "Potwierdzone",
    status: "Oczekiwanie na admina",
    superiorEmail,
  });

  let duplicatesInfo = "";
  try {
    const duplicates = rejectDuplicateRequests(sheet, primaryEmail, rowNumber);
    if (duplicates.length) {
      duplicatesInfo = `\nOdrzucono starsze zgłoszenia tego wniosku, wiersze: ${duplicates.join(
        ", "
      )}\n`;
    }
  } catch (err) {
    // Don't fail the confirmation because of the duplicate cleanup
    errorHandler(err as Error, "rejectDuplicateRequests", {
      primaryEmail,
      rowNumber,
    });
  }

  sendEmail(
    ADMIN_MAIL,
    `Odpowiedź przełożonego ${primaryEmail}`,
    `Opiekun ${superiorEmail} potwierdził założenie konta ${primaryEmail}

Wiersz: ${rowNumber}
Zobacz: ${link}
${duplicatesInfo}`
  );
}

function confirmExistingUser(
  googleUser: GoogleAppsScript.AdminDirectory.Schema.User,
  superiorMail: string
) {
  const now = new Date();

  const currentRelations = googleUser.relations || [];

  // Remove deactivation schedule and update confirmation date
  const updatedRelations = currentRelations.filter(
    (r: GoogleAppsScript.AdminDirectory.Schema.UserRelation) =>
      r.customType !== "scheduled_for_deactivation" &&
      r.customType !== "confirmation_date" &&
      r.type !== "manager"
  );

  updatedRelations.push({
    type: "custom",
    customType: "confirmation_date",
    value: now.toISOString(),
  });
  updatedRelations.push({
    type: "manager",
    value: superiorMail,
  });

  AdminDirectory.Users!.patch(
    { relations: updatedRelations },
    googleUser.primaryEmail!
  );

  const subject = "Konto @zhr.pl zostało potwierdzone";
  const htmlBody = renderTemplate(
    "deactivationCancelled",
    { mail: googleUser.primaryEmail },
    subject
  ).getContent();

  sendEmail(
    [googleUser.primaryEmail, googleUser.recoveryEmail].join(","),
    subject,
    "",
    { htmlBody }
  );
}

function htmlErrorHandler(
  err: Error,
  {
    context,
    func = "unknown",
    isOrgUnitPathError = false,
  }: { context: any; func?: string; isOrgUnitPathError?: boolean }
) {
  errorHandler(err, func, context);
  const title = "Wystąpił błąd";
  return renderTemplate(
    "superiorError",
    { error: err.message, isOrgUnitPathError },
    title
  );
}
