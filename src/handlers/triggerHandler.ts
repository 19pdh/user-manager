type Spreadsheet = GoogleAppsScript.Spreadsheet.Spreadsheet;

/**
 * Every installable trigger of the project, in one place.
 * Hours are in the script time zone (appsscript.json: Europe/Warsaw);
 * atHour(h) runs the job at some point between h:00 and h+1:00.
 * scheduleForDeactivation is run by hand for now, so it's not listed.
 */
const MANAGED_TRIGGERS: {
  handler: string;
  description: string;
  create: (spreadsheet: Spreadsheet) => void;
}[] = [
  {
    handler: "onFormSubmit",
    description: "po wysłaniu formularza",
    create: (spreadsheet) =>
      ScriptApp.newTrigger("onFormSubmit")
        .forSpreadsheet(spreadsheet)
        .onFormSubmit()
        .create(),
  },
  {
    handler: "onEdit",
    description: "po edycji arkusza",
    create: (spreadsheet) =>
      ScriptApp.newTrigger("onEdit")
        .forSpreadsheet(spreadsheet)
        .onEdit()
        .create(),
  },
  dailyTrigger("autoApprove", 7),
  dailyTrigger("freshCleanup", 17),
  dailyTrigger("oldCleanup", 18),
];

function dailyTrigger(handler: string, hour: number) {
  return {
    handler,
    description: `codziennie ${hour}:00–${hour + 1}:00`,
    create: () =>
      ScriptApp.newTrigger(handler)
        .timeBased()
        .everyDays(1)
        .atHour(hour)
        .create(),
  };
}

/**
 * Deletes the current user's triggers for the handlers in MANAGED_TRIGGERS and
 * creates them again, so the code is the single source of truth for triggers.
 * Triggers for other handlers are left alone.
 *
 * Only the current user's triggers are visible to the script, so always run it
 * from the same account (the one the jobs should run as). Available from the
 * Apps Script editor and the sheet menu "Konta @zhr.pl".
 */
export function setupTriggers(): void {
  console.info("[setupTriggers] Recreating managed triggers");
  const managed = MANAGED_TRIGGERS.map((t) => t.handler);

  let removed = 0;
  for (const trigger of ScriptApp.getProjectTriggers()) {
    if (managed.includes(trigger.getHandlerFunction())) {
      ScriptApp.deleteTrigger(trigger);
      removed++;
    }
  }
  console.log(`[setupTriggers] Removed ${removed} existing triggers`);

  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  for (const { handler, description, create } of MANAGED_TRIGGERS) {
    create(spreadsheet);
    console.log(
      `[setupTriggers] Created trigger for ${handler} (${description})`,
    );
  }

  const summary = `Usunięto ${removed} poprzednich triggerów i utworzono ${
    MANAGED_TRIGGERS.length
  }:\n${MANAGED_TRIGGERS.map((t) => `- ${t.handler}: ${t.description}`).join(
    "\n",
  )}`;
  console.info(`[setupTriggers] Finished. ${summary}`);

  try {
    SpreadsheetApp.getUi().alert(
      "Triggery zaktualizowane",
      summary,
      SpreadsheetApp.getUi().ButtonSet.OK,
    );
  } catch (e) {
    // No UI when run from the Apps Script editor; the log is enough there
  }
}
