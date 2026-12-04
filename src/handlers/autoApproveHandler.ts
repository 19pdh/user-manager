import { ADMIN_MAIL } from "../config";
import { getSheet, getRow, labelToColumnLetter } from "../lib/sheet";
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
  // Read only the status column first, it narrows the rows the most
  const statusColumn = labelToColumnLetter(sheet, "status");
  const statuses = sheet
    .getRange(`${statusColumn}:${statusColumn}`)
    .getValues()
    .map(([v]: any[]) => v);
  const approved: string[] = [];
  const failed: string[] = [];

  for (let i = 1; i < statuses.length; i++) {
    if (statuses[i] !== "Oczekiwanie na admina") continue;

    const row = i + 1;
    let primaryEmail = "";
    try {
      const data = getRow(sheet, row);
      primaryEmail = data.primaryEmail;
      if (data.exists || !data.timestamp) continue;

      const confirmedAt = new Date(data.timestamp).getTime();
      if (isNaN(confirmedAt) || now - confirmedAt < AUTO_APPROVE_DELAY_MS) {
        continue;
      }

      console.log(`[autoApprove] Approving ${primaryEmail} (row ${row})`);
      if (approveRequest(sheet, row)) {
        approved.push(`${primaryEmail} (wiersz ${row})`);
        Utilities.sleep(2000); // Wait 2s to avoid hitting rate limits
      }
    } catch (e) {
      console.error(`[autoApprove] Failed to process row ${row}: ${e}`);
      failed.push(`Wiersz ${row} ${primaryEmail}: ${e}`);
    }
  }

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
