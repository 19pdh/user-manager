import { ADMIN_MAIL, SURVEY_LINK } from "../config";
import {
  labelToColumnLetter,
  getField,
  getSheet,
  updateRow,
  getRow,
} from "../lib/sheet";
import { getGoogleUser, deleteUser } from "../lib/user";
import { sendEmail, renderTemplate, errorHandler } from "../lib/utils";

/**
 * @param {Date} date1 The date
 * @param {Date} date2 The date
 */
function dayDiff(date1: Date, date2: Date): number {
  if (!(date1 instanceof Date && date2 instanceof Date)) {
    throw new Error(
      `Function dayDiff expected arguments to be of type Date, got: ${typeof date1}, ${typeof date2}`
    );
  }
  const diffTime = Math.abs(date2.getTime() - date1.getTime());
  const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));
  return diffDays;
}

/**
 * True if the date is on the day seven days ago or earlier.
 * Not just "exactly seven days ago", so a missed daily run is caught up the next day.
 */
function isAtLeastSevenDaysAgo(dateToCheck: Date): boolean {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 6);
  cutoff.setHours(0, 0, 0, 0); // start of the day six days ago
  return dateToCheck.getTime() < cutoff.getTime();
}

function cleanupPendingRequests(): {
  rejected: string[];
  failed: string[];
} {
  console.info("[cleanupPendingRequests] Cleaning up pending requests");
  const rejected: string[] = [];
  const failed: string[] = [];
  const sheet = getSheet();
  const columnA1Notation = labelToColumnLetter(sheet, "timestamp");
  const range = sheet.getRange(`${columnA1Notation}:${columnA1Notation}`);
  const values = range.getValues().map(([v]: any[]) => v);

  for (let i = 1; i < values.length; i++) {
    const timestamp = values[i];
    if (!timestamp) continue;
    const date = new Date(timestamp);
    if (!isAtLeastSevenDaysAgo(date)) continue;

    const row = i + 1;
    try {
      const status = getField(sheet, row, "status");
      if (status !== "Oczekiwanie na opiekuna") continue;

      const { recoveryEmail, primaryEmail } = getRow(sheet, row);
      console.log(
        `[cleanupPendingRequests] Rejecting request for ${primaryEmail}`
      );

      if (recoveryEmail) {
        const subject = `Twój wniosek o konto @zhr.pl został odrzucony`;
        const htmlBody = renderTemplate(
          "requestRefused",
          { mail: primaryEmail, surveyLink: SURVEY_LINK },
          subject
        ).getContent();
        sendEmail(recoveryEmail, subject, "", {
          htmlBody,
        });
        Utilities.sleep(2000); // Wait 2s to avoid hitting rate limits
      }

      updateRow(sheet, row, { status: "Odmówiono" });
      rejected.push(`${primaryEmail} (wiersz ${row})`);
    } catch (e) {
      console.error(
        `[cleanupPendingRequests] Failed to process row ${row}: ${e}`
      );
      failed.push(`Wiersz ${row}: ${e}`);
    }
  }

  console.info(
    "[cleanupPendingRequests] Finished cleaning up pending requests"
  );
  return { rejected, failed };
}

/**
 * Returns emails of freshly created users (older than a week, but younger than 3 weeks)
 * @param {SpreadsheetApp.Sheet} sheet - sheet with users
 */
function getFreshUserEmails(
  sheet: GoogleAppsScript.Spreadsheet.Sheet
): string[] {
  const columnA1Notation = labelToColumnLetter(sheet, "timestamp");
  const range = sheet.getRange(`${columnA1Notation}:${columnA1Notation}`);
  const values = range.getValues().map(([v]: any[]) => v);
  const today = new Date();
  const emails: string[] = [];

  for (let i = 2; i < values.length; i++) {
    const diff = dayDiff(new Date(values[i]), today);
    if (!(diff > 7 && diff < 21)) continue;

    const row = i + 1;
    if (getField(sheet, row, "exists")) {
      emails.push(getField(sheet, row, "primaryEmail"));
    }
  }
  return emails;
}

/**
 * Cleanup of stale pending requests and accounts that haven't been activated.
 * Every request and user is processed on its own, so a single failure doesn't stop the job.
 */
export function freshCleanup(): void {
  console.info("[freshCleanup] Starting fresh cleanup job");
  const { rejected, failed } = cleanupPendingRequests();

  const sheet = getSheet();
  const emails = getFreshUserEmails(sheet);
  const deleted: string[] = [];

  for (const email of emails) {
    try {
      const user = getGoogleUser(email);
      if (isAccountInactive(user) && user.primaryEmail) {
        console.log(`[freshCleanup] To delete ${user.primaryEmail}`);
        deleteUser(user.primaryEmail);
        deleted.push(user.primaryEmail);
        Utilities.sleep(2000); // Wait 2s to avoid hitting rate limits
      }
    } catch (e) {
      console.error(`[freshCleanup] Failed to process user ${email}: ${e}`);
      failed.push(`${email}: ${e}`);
    }
  }

  if (failed.length) {
    const errorSummary = `Błędy podczas przetwarzania freshCleanup:\n\n${failed.join(
      "\n"
    )}`;
    errorHandler(errorSummary, "freshCleanup", { count: failed.length });
  }

  let summary = "";
  if (rejected.length) {
    summary += `Odrzucono wnioski bez odpowiedzi opiekuna (${
      rejected.length
    }):\n${rejected.map((r) => `- ${r}`).join("\n")}\n\n`;
  }
  if (deleted.length) {
    summary += `Usunięto nieaktywnych użytkowników (${
      deleted.length
    }):\n${deleted.map((d) => `- ${d}`).join("\n")}\n\n`;
  }

  if (summary) {
    sendEmail(ADMIN_MAIL, "freshCleanup: raport z wykonania", summary);
  }
  console.info("[freshCleanup] Finished fresh cleanup job");
}

/**
 * Check if Google User was never activated (the user hasn't logged in)
 * @param {AdminDirectory.Schema.User} user User fetched with Google API
 */
function isAccountInactive(
  user: GoogleAppsScript.AdminDirectory.Schema.User
): boolean {
  if (!user.lastLoginTime) {
    return false;
  }
  return user.lastLoginTime === "1970-01-01T00:00:00.000Z";
}
