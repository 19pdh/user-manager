# AGENTS.md

Notes for AI agents and contributors working on this repository.
Migrated from Jules memory (Dec 2026) and verified against the code at version 1.4.2.

## Project

Google Apps Script application written in TypeScript that automates Google Workspace
user management and Google Groups / org units for the `zhr.pl` domain. It glues together
Google Forms, Sheets, Gmail and the Admin Directory API.

## Working agreements

- **Deep planning before non-trivial tasks:** ask clarifying questions iteratively until
  requirements and assumptions are clear, and only then propose a plan.
- **Language:** code, comments, logs and process documentation (README, Mermaid diagrams
  and their comments) are in **English**. Everything user-facing (email templates, email
  subjects, sheet statuses, UI alerts, admin report emails) is in **Polish**.
- **Keep changes separate:** one logical change per commit. Docs, refactors or fixes found
  along the way, and the feature itself each go in their own commit, so they can be
  reviewed and reverted on their own.

## Architecture

Entry points are registered in `src/index.ts` (`userManagerHandlers`, so rollup doesn't
tree-shake them):

| Handler | File | Trigger |
| --- | --- | --- |
| `onFormSubmit` | `src/handlers/formHandler.ts` | Installable form-submit trigger: validates the request and emails the superior |
| `doPost` | `src/handlers/httpHandler.ts` | Web app POST: superior confirmation (Google Sign-In JWT) |
| `onEdit` | `src/handlers/editHandler.ts` | Installable edit trigger: resends superior email / creates account |
| `freshCleanup` | `src/handlers/cleanupHandler.ts` | Time-based (daily 17–18): rejects stale requests, deletes never-activated accounts |
| `autoApprove` | `src/handlers/autoApproveHandler.ts` | Time-based (daily 7–8): approves requests 24h after superior confirmation |
| `setupTriggers` | `src/handlers/triggerHandler.ts` | Manual (editor or sheet menu): deletes and recreates all installable triggers |
| `scheduleForDeactivation` | `src/handlers/deactivationHandler.ts` | Manual for now: schedules 2+ year old accounts for re-confirmation |
| `oldCleanup` | `src/handlers/deactivationHandler.ts` | Time-based (daily 18–19): sends reminders and suspends accounts past the deadline |
| `onOpen`, `groupUpdateHandler` | `src/handlers/groupUpdateHandler.ts` | Sheet menu "Konta @zhr.pl": syncs `LEADERS_GROUP` from the selected cells |

Shared code is in `src/lib/`: `sheet.ts` (row access by header label), `user.ts`
(Directory API), `approval.ts` (`approveRequest`), `utils.ts` (email, templates, errors),
`auth.ts` (JWT verification).

### Configuration

`src/config.ts` exports all config constants (`RESPONSE_SHEET`, `MANAGER_MAIL`, `ADMIN_MAIL`,
`ADMIN_NAME`, `APP_URL`, `LEADERS_GROUP`, `NONLEADERS_GROUP`, `UNIT_GROUP`, `SURVEY_LINK`,
`GOOGLE_CLIENT_ID`, `PROXY_URL`). The values come from `.env` (see `example.env`) and are
inlined at **build time** by `rollup-plugin-dotenv`. They aren't read at runtime.

## Request lifecycle (data model)

Sheet `RESPONSE_SHEET` holds one row per request. Columns are looked up **by header label**
(`getRow`, `getField`, `updateRow` in `src/lib/sheet.ts`). The labels used are `status`,
`timestamp`, `name`, `surname`, `troupName`, `isUnit`, `superiorEmail`, `superiorResponse`,
`primaryEmail`, `recoveryEmail`, `recoveryPhone` and `exists`. The only exception is
`onEdit`, which assumes `status` is **column 1**.

Statuses (Polish, exact strings):

1. **Form submitted** (`onFormSubmit`):
   - If the requested address is taken (`userExists`), status becomes `Odmówiono` and the
     applicant gets `emailTaken.html` with a button to `SURVEY_LINK` to apply again. The
     email also explains how to restore a suspended account: forward the earlier
     deactivation email to a superior. It deliberately has **no** confirmation link,
     because the address may belong to a different person with the same name.
   - Otherwise status becomes `Oczekiwanie na opiekuna` and the superior gets
     `superior.html` with the link `${PROXY_URL}/confirm-zhr.html?id=<mail>`.
   - Units (`troupName` set) use the address given in the form. People get
     `firstname.lastname@zhr.pl` from `proposeEmail`.
2. **Superior confirms** (`doPost`): the superior signs in with Google, the JWT is verified, and
   the superior must be in the `LEADERS_GROUP` org unit. The row gets
   `superiorResponse = Potwierdzone`, `status = Oczekiwanie na admina`,
   `timestamp = now`, and an email goes to `ADMIN_MAIL`. That email says the request will
   be approved automatically.
   Only rows in `Oczekiwanie na opiekuna` get confirmed. Another click on a row that is
   already `Oczekiwanie na admina` does nothing, so the 24h window isn't reset. For a closed
   request (`Odmówiono`, `Usunięto`) the superior gets a plain-language explanation and a
   link to the form (`requestClosed.html`, `RequestClosedError`), without notifying the
   admins, because the applicant just has to apply again. Any other status is a standard
   error (error page plus admin email). That way a later click can't bring back a vetoed
   or deleted request.
   **Duplicates:** an applicant can submit the form several times. `getUser` confirms
   only the newest row for that `primaryEmail`, so `rejectDuplicateRequests`
   (`src/lib/approval.ts`) quietly sets the older rows to `Odmówiono` (comparison ignores
   case, only for rows in `Oczekiwanie na opiekuna` or `Oczekiwanie na admina`) and lists
   them in the admin email. Without this, `freshCleanup` would later send those
   applicants a misleading "request rejected" email.
3. **Approval:** either an admin sets `status` to `Zatwierdzono` by hand (`onEdit`), or
   `autoApprove` approves it at least 24h after the superior's confirmation. To veto, an
   admin sets `Odmówiono` before then. No email goes to the applicant in that case.
   Both paths call `approveRequest(sheet, row)` (`src/lib/approval.ts`). It creates the
   account (`createUser`, `changePasswordAtNextLogin: true`), **then** sets
   `status = Zatwierdzono`, `exists = true` and `timestamp = now`, and emails the password
   to `recoveryEmail` (`created.html`). If it fails, the row stays as it was.
   `onEdit` reports errors through `errorHandler`.
4. **Resend:** if `ADMIN_MAIL` or `MANAGER_MAIL` manually sets `status` back to
   `Oczekiwanie na opiekuna`, `onEdit` emails the superior again.

Key facts:

- `onEdit` only reacts to edits made by `ADMIN_MAIL` or `MANAGER_MAIL` in column 1.
- **Changes made by scripts (`setValue`) don't fire `onEdit`.** Any automation that changes
  `status` has to call the logic directly (for example `approveRequest`). Just writing the
  status does nothing.
- **Pending requests exist only in the sheet**, with no Workspace account. Rejecting or
  cleaning them up means updating `status`, never calling the Directory API.
- `recoveryEmail` is the applicant's personal contact address. All emails about a pending
  request go there.
- `timestamp` depends on the stage: submission time while `Oczekiwanie na opiekuna`,
  superior-confirmation time while `Oczekiwanie na admina`, and account-creation time once
  the account exists. Time-based jobs rely on it.
- `userExists(mail)` (`src/lib/user.ts`) checks both `AdminDirectory.Users` and
  `AdminDirectory.Groups` in try/catch blocks and returns a boolean.

### Time-based jobs

- `freshCleanup` does two things:
  - `cleanupPendingRequests` sets `Odmówiono` on `Oczekiwanie na opiekuna` rows whose
    `timestamp` is **7 or more days old** and sends `requestRefused.html`. Missed daily
    runs are caught up on the next run.
  - It deletes accounts created 7–21 days ago that never logged in
    (`lastLoginTime` = epoch) and still have `changePasswordAtNextLogin`, sets the row to
    `Usunięto`, and emails the admin a summary.
- `autoApprove` (daily at about 7:00): approves every `Oczekiwanie na admina` row whose
  `timestamp` is at least 24h old and `exists` is empty. It reads the `status` column
  first, then only the matching rows. Failed rows keep their status, are reported once
  and are retried the next day. Approved rows go into the summary email. It can't be
  turned off.
- `scheduleForDeactivation`: users in `NONLEADERS_GROUP` whose `confirmation_date` relation
  (or `creationTime`) is more than 2 years old get a `scheduled_for_deactivation` relation
  (now + 30 days) and `deactivationNotice.html`.
- `oldCleanup` sends reminders 14, 7 and 1 days before the deadline, then suspends the user
  and sends `deactivationPerformed.html` to the recovery address. That email has the same
  superior confirmation link as `deactivationNotice.html`.
- **Re-confirmation reuses `doPost`.** The deactivation link goes to the user (primary and
  recovery address), who must forward it to their current superior. If `doPost` finds an
  existing Directory user, it clears the deactivation schedule, refreshes
  `confirmation_date` and `manager`, and sends `deactivationCancelled.html`. This works
  for any existing account, scheduled for deactivation or not. **A suspended account is
  restored** (`suspended: false` in the same `patch` call, with no time limit), and
  `ADMIN_MAIL` is notified. `deactivationCancelled.html` is worded to fit both active and
  restored accounts. The password isn't changed.

## Coding conventions

### Logging

- Use `console.*`, never `Logger.log`. Logs are in English.
- `console.info` for flow and milestones, `console.log` for details and data,
  `console.error` for exceptions.
- Format: `[FunctionName] Message`, for example
  `[onFormSubmit] Started handling form submission`.

### Errors and batch jobs

- `errorHandler(err, func, context)` in `src/lib/utils.ts` is the standard way to email
  exception details to `MANAGER_MAIL` and `ADMIN_MAIL`.
- Batch jobs wrap the work for each item in `try...catch` so one failure doesn't stop the
  run. Follow the pattern in `oldCleanup` and `scheduleForDeactivation`: collect failures,
  call `errorHandler` **once** with the summary after the loop, and collect successes into
  an admin summary email (`sendEmail(ADMIN_MAIL, "<job>: raport …", summary)`).
  `oldCleanup`, `scheduleForDeactivation` and `freshCleanup` all follow this pattern.
- Summaries for deactivation jobs list each notified user with email, deadline and days
  left.

### Reading the sheet

The response sheet is large, so don't load all of it into memory
(`getDataRange().getValues()`). Read the **single most selective column** first with
`getColumnValues(sheet, label)`, for example `status` or `primaryEmail`. Filter in memory,
then read only the matching rows with `getRow` / `getField`. See `getUser` and
`autoApprove`.
`getColumnValues` reads only up to `getLastRow()` and keeps the indexing simple: index `i`
is sheet row `i + 1` (index 0 is the header). Don't use `getRange("X:X")`, because it
also reads every empty row up to `getMaxRows()`.

### Gmail rate limits

When sending emails in bulk, call `Utilities.sleep(2000)` after each send to avoid the
"Gmail operation not allowed" rate-limit error.

### Email templates

- Templates are in `src/templates/`, with camelCase file names (`requestRefused.html`,
  `emailTaken.html`). `npm run build` copies them to `build/`.
- Always render with `renderTemplate(templateName, data, title)` from `src/lib/utils.ts`.
  It fills the content template, puts it inside `layout.html` and uses `title` for
  `<title>`. Send the result as `htmlBody` with `.getContent()`.
- `layout.html` holds the HTML skeleton, `<head>`, all CSS, the `.container` wrapper and
  `.footer`. Content templates contain **only** their own markup (`.header` and
  `.content` divs), with no `<html>`, `<head>` or `<body>`.
- Use CSS classes from `layout.html`, not inline styles. That keeps link colours readable
  when email clients strip backgrounds.
- `confirm.html` is an exception. It's a standalone web page (the superior's Google
  Sign-In page), built into `build/confirm-zhr.html` with `GOOGLE_CLIENT_ID` and `APP_URL`
  inserted, and hosted at `PROXY_URL`.

## Build and deploy

- Build with `npm run build`. Rollup loads `.env` itself (`dotenv`). The `postbuild` step
  uses `cp`, so on Windows run it from Git Bash.
- **Automated deploy:** pushing a tag that starts with `v` runs
  `.github/workflows/deploy.yml`, which builds and then runs `utils/ci.sh`
  (`clasp push --force`, then redeploys **every existing deployment** so Web App URLs stay
  the same, or creates one if there are none).
- The required GitHub secrets (environment `production`) are `CLASPRC_JSON`
  (contents of `~/.clasprc.json`), `ENV_FILE` (contents of `.env`) and `SCRIPT_ID`.
- **Manual deploy to several sheets:** `cd build && ../utils/updateSheets.sh ../utils/sheets.json`
  only runs `clasp push` for each script. It doesn't touch deployments.
- **Triggers:** clasp can't create triggers, so `setupTriggers` (`MANAGED_TRIGGERS` in
  `src/handlers/triggerHandler.ts`) is the single source of truth. It covers
  `onFormSubmit`, `onEdit` and the daily `autoApprove` (7–8), `freshCleanup` (17–18) and
  `oldCleanup` (18–19), with hours in the script time zone (`Europe/Warsaw`). It deletes
  the current user's triggers for these handlers and creates them again, and leaves other
  triggers alone. Run it from the sheet menu "Konta @zhr.pl → Utwórz triggery od nowa"
  after deploying to a new sheet or changing a schedule. **Always run it from the same
  account** (the one the jobs run as): a script only sees its own user's triggers, so
  triggers created by another account would stay and run twice. `scheduleForDeactivation`
  is run by hand for now. To change a schedule, edit `MANAGED_TRIGGERS`, not the Apps
  Script UI.
- There are no automated tests (`npm test` is a placeholder).
