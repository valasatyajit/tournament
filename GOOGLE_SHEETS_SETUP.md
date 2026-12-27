# Google Sheets & Apps Script Setup Guide (Lion eSports BGMI)

## 1. Connect & Deploy `google-apps-script/Code.gs`
1. Open your existing Google Sheet and copy its **Spreadsheet ID** from the URL:
   `https://docs.google.com/spreadsheets/d/<YOUR_SPREADSHEET_ID>/edit`
2. Open **Extensions → Apps Script** (or your existing standalone script at `script.google.com`).
3. Replace the entire `Code.gs` contents with `google-apps-script/Code.gs`.
4. Paste your Spreadsheet ID into line 20:
   `var SPREADSHEET_ID = '<YOUR_SPREADSHEET_ID>';`
   *(Ensure your registration sheet tab is named `Registrations`.)*
5. *(Recommended)* In Apps Script **Run** dropdown, select `testAppendRegistration` and click **Run** once to authorize Google Sheets & Google Drive permissions and verify a test row saves into `Registrations`.
6. *(Optional security)* In **Project Settings → Script Properties**, add `API_SECRET` matching `APPS_SCRIPT_SECRET` in your server environment.
7. Click **Deploy → Manage deployments → Edit (pencil) → Version: New version** *(or **Deploy → New deployment**)*:
   - **Select type**: `Web app`
   - **Execute as**: `Me`
   - **Who has access**: `Anyone`
8. Copy the **Web app URL** (`https://script.google.com/macros/s/.../exec`). You can verify it in your browser by visiting `<WEB_APP_URL>?action=health`.

## 2. Connect the Website (Single Configuration Variable)
Set these server environment variables (see `.env.example`):
- `APPS_SCRIPT_URL=<your deployed Web app URL>`
- `APPS_SCRIPT_SECRET=<same secret as Script Properties API_SECRET>`
- `ADMIN_PASSCODE=<your chosen passcode for /organizer>` *(optional; if omitted, `/organizer` shows a first-run setup form)*

## 3. Optional: Cloudflare Worker CORS Proxy (For Static Hosting)
If you host `index.html` separately on static hosting (without `server.js`):
1. Deploy `cloudflare-worker/worker.js` to Cloudflare Workers.
2. Add `APPS_SCRIPT_URL` and `APPS_SCRIPT_SECRET` as Worker secrets.
3. Update `API_CONFIG.baseUrl` in `src/sheets-api.js` (one single variable) to your Worker URL.
