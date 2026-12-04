import { getRow, updateRow } from "./sheet";
import { createUser, generatePassword } from "./user";
import { sendEmail, renderTemplate } from "./utils";
import { NONLEADERS_GROUP, UNIT_GROUP } from "../config";

/**
 * Approves an account request: creates the Google Workspace account,
 * marks the row as approved and sends the credentials to the applicant.
 *
 * The status is written only after the account was created, so a failed
 * attempt leaves the row as it was. Throws on failure.
 *
 * @returns false if the account already existed and nothing was done
 */
export function approveRequest(
  sheet: GoogleAppsScript.Spreadsheet.Sheet,
  row: number
): boolean {
  const userToCreate = getRow(sheet, row);

  if (userToCreate.exists) {
    console.log(
      `[approveRequest] User in row ${row} already exists, skipping creation`
    );
    return false;
  }

  let orgUnitPath = NONLEADERS_GROUP;
  if (userToCreate.isUnit) {
    orgUnitPath = UNIT_GROUP;
    // Split troupName into name and surname
    // Last word used as surname, rest as (first) name

    const parts = userToCreate.troupName
      .trim() // remove trailing/leading spaces
      .split(/\s+/); // split by one or more spaces

    if (parts.length < 2) {
      parts.push(parts[0]);
    }
    userToCreate.surname = parts.pop();
    userToCreate.name = parts.join(" ");
  }

  const password = generatePassword(10);

  createUser(
    userToCreate.name,
    userToCreate.surname,
    userToCreate.primaryEmail,
    userToCreate.recoveryEmail,
    userToCreate.recoveryPhone,
    orgUnitPath,
    password,
    userToCreate.superiorEmail
  );
  updateRow(sheet, row, {
    status: "Zatwierdzono",
    timestamp: new Date(),
    exists: true,
  });
  const subject = "⚜️ Twój mail @zhr.pl jest już gotowy!";
  const htmlBody = renderTemplate(
    "created",
    { mail: userToCreate.primaryEmail, password: password },
    subject
  ).getContent();
  sendEmail(userToCreate.recoveryEmail, subject, "", {
    htmlBody,
  });
  return true;
}

const PENDING_STATUSES = ["Oczekiwanie na opiekuna", "Oczekiwanie na admina"];

/**
 * Silently rejects older duplicate requests for the same address.
 *
 * An applicant can submit the form several times. The superior's confirmation
 * applies to the newest row only, so the older pending rows would otherwise be
 * rejected by freshCleanup a week later with a misleading email.
 *
 * @returns row numbers that were set to 'Odmówiono'
 */
export function rejectDuplicateRequests(
  sheet: GoogleAppsScript.Spreadsheet.Sheet,
  primaryEmail: string,
  keepRow: number
): number[] {
  const normalize = (mail: any) => String(mail).trim().toLowerCase();
  const target = normalize(primaryEmail);
  const [headers, ...rows] = sheet.getDataRange().getValues();
  const statusCol = headers.indexOf("status");
  const emailCol = headers.indexOf("primaryEmail");
  if (statusCol == -1 || emailCol == -1) {
    throw new Error("The label status or primaryEmail was not found in document");
  }

  const rejected: number[] = [];
  rows.forEach((values, i) => {
    const row = i + 2; // header is row 1
    if (
      row !== keepRow &&
      normalize(values[emailCol]) === target &&
      PENDING_STATUSES.includes(values[statusCol])
    ) {
      updateRow(sheet, row, { status: "Odmówiono" });
      rejected.push(row);
    }
  });

  if (rejected.length) {
    console.log(
      `[rejectDuplicateRequests] Rejected duplicates of ${primaryEmail} in rows ${rejected.join(
        ", "
      )}`
    );
  }
  return rejected;
}
