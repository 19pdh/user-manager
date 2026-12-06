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
