/**
 * Daily time-based jobs that setupTriggers keeps registered.
 * Other jobs (freshCleanup, oldCleanup, scheduleForDeactivation) still have
 * manually created triggers, so they are not listed here to avoid duplicates.
 */
const DAILY_JOBS: { handler: string; hour: number }[] = [
  { handler: "autoApprove", hour: 7 },
];

/**
 * Idempotently creates the daily triggers listed in DAILY_JOBS.
 * Run it once per script, from the Apps Script editor or the sheet menu,
 * as the account the jobs should run as.
 */
export function setupTriggers(): void {
  console.info("[setupTriggers] Ensuring daily triggers exist");
  const existing = ScriptApp.getProjectTriggers().map((t) =>
    t.getHandlerFunction()
  );
  const created: string[] = [];

  for (const { handler, hour } of DAILY_JOBS) {
    if (existing.includes(handler)) {
      console.log(`[setupTriggers] Trigger for ${handler} already exists`);
      continue;
    }
    ScriptApp.newTrigger(handler)
      .timeBased()
      .everyDays(1)
      .atHour(hour)
      .create();
    created.push(handler);
    console.log(
      `[setupTriggers] Created daily trigger for ${handler} at ${hour}:00`
    );
  }

  console.info(
    `[setupTriggers] Finished, created: ${created.join(", ") || "none"}`
  );
}
