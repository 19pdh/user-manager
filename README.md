# user manager

Those scripts combine Google Forms, Sheets, Gmail and Admin panel together, to enable user creation
automatization. User registers using Forms, the data is passed to Sheets and mail is being
sent to the superior (passed in form field). After the superior confirms the validity of request, the
admin is notified via email. The request is approved automatically 24 hours later by the daily
`autoApprove` job, unless the admin approves it earlier (status `Zatwierdzono`) or rejects it
(status `Odmówiono`) in the sheet.

After deploying to a new sheet or changing a schedule, run **Konta @zhr.pl → Utwórz triggery od nowa**
(or `setupTriggers` from the Apps Script editor), always from the same account. It deletes and recreates
all installable triggers (form submit, sheet edit and the daily jobs).

See [AGENTS.md](AGENTS.md) for architecture, request lifecycle and coding conventions.

## Build

The app is written with typescript modules for good ✨developer experience✨

But Google App Script doesn't handle modules, so we need to bundle the app:

```sh
npm run build
```

Rollup reads `.env` on its own. The `postbuild` step uses `cp`, so on Windows run it from Git Bash.

## Deploy

For manual deployment to multiple sheets there is a script in `/utils`, which uses [clasp](https://github.com/google/clasp)
(it only pushes code, it does not update deployments)

```
cd build
../utils/updateSheets.sh ../utils/sheets.json
```

What's in the `sheets.json`? You need to pass id to the compliant Google Sheet document.
Send mail request for template at: patryk.niedzwiedzinski at zhr.pl

## Automatic Deployment (GitHub Actions)

The project includes a GitHub Actions workflow to automate deployment upon pushing a new tag (e.g., `v1.0.0`).
It runs `utils/ci.sh`, which pushes the code and redeploys every existing deployment, so Web App URLs stay the same.

### Prerequisities

You need to set up the following secrets in your GitHub repository settings:

1.  **`CLASPRC_JSON`**:

    - Login to Clasp locally: `npx clasp login`
    - This will create a `~/.clasprc.json` file.
    - Copy the content of this file and paste it as the secret value.

2.  **`ENV_FILE`**:

    - Content of your `.env` file (see `example.env`).

3.  **`SCRIPT_ID`**:
    - ID of script in script.google.com to deploy to (Sheets > Addons > Apps Script > id in url)
