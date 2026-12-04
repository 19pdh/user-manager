import { ADMIN_MAIL } from "../config";
import { getSheet } from "../lib/sheet";
import { approveRequest } from "../lib/approval";
import { sendEmail, errorHandler } from "../lib/utils";

export const AUTO_APPROVE_DELAY_MS = 24 * 60 * 60 * 1000; // 24 hours

/**
 * Daily job that approves requests confirmed by a superior at least 24 hours ago.
 *
 * Takes every row with status 'Oczekiwanie na admina' whose timestamp
 * (time of the superior's confirmation) is at least AUTO_APPROVE_DELAY_MS old.
 * An admin can veto a request before that by setting its status to 'Odmówiono'.
 * Failed rows keep their status and are retried on the next run.
 */
export function autoApprove(): void {
  console.info("[autoApprove] Starting auto-approve job");
  const sheet = getSheet();
  const now = new Date().getTime();
  // Read the whole sheet once; getRow reads cell by cell and is too slow for every row
  const [headers, ...rows] = sheet.getDataRange().getValues();
  const col = (label: string) => {
    const index = headers.indexOf(label);
    if (index == -1) {
      throw new Error(`The label ${label} was not found in document`);
    }
    return index;
  };
  const statusCol = col("status");
  const timestampCol = col("timestamp");
  const existsCol = col("exists");
  const emailCol = col("primaryEmail");
  const approved: string[] = [];
  const failed: string[] = [];

  rows.forEach((values, i) => {
    const row = i + 2; // header is row 1
    const primaryEmail = values[emailCol];
    if (values[statusCol] !== "Oczekiwanie na admina" || values[existsCol]) {
      return;
    }
    if (!values[timestampCol]) return;
    const confirmedAt = new Date(values[timestampCol]).getTime();
    if (isNaN(confirmedAt) || now - confirmedAt < AUTO_APPROVE_DELAY_MS) {
      return;
    }

    try {
      console.log(`[autoApprove] Approving ${primaryEmail} (row ${row})`);
      if (approveRequest(sheet, row)) {
        approved.push(`${primaryEmail} (wiersz ${row})`);
        Utilities.sleep(2000); // Wait 2s to avoid hitting rate limits
      }
    } catch (e) {
      console.error(`[autoApprove] Failed to process row ${row}: ${e}`);
      failed.push(`Wiersz ${row} ${primaryEmail}: ${e}`);
    }
  });

  if (failed.length) {
    const errorSummary = `Błędy podczas przetwarzania autoApprove:\n\n${failed.join(
      "\n"
    )}`;
    errorHandler(errorSummary, "autoApprove", { count: failed.length });
  }

  if (approved.length) {
    sendEmail(
      ADMIN_MAIL,
      "autoApprove: raport z wykonania",
      `Automatycznie zatwierdzono wnioski (${
        approved.length
      }):\n${approved.map((a) => `- ${a}`).join("\n")}\n`
    );
  }
  console.info("[autoApprove] Finished auto-approve job");
}
