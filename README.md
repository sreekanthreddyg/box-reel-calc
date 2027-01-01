# Box and Reel Calculator

Enter box sizes, liner and flute values, and quantities. The page calculates REST, TOTAL GSM, box weight and reel weight, and saves every entry to an Excel file on your computer. It can also save to Google Drive. Everything works offline unless you use Google Drive.

## Open the project in Visual Studio

1. Open Visual Studio and choose **File → Open → Folder**, then select this folder.
2. Open the **Terminal** (View → Terminal) and run `npm install` once. This installs jsdom, which is used only for tests.

## Work on the page

- Open `index.html` in Chrome or Edge to use the page. It runs offline and loads the files in `src/` and `vendor/` directly.
- Edit the files in `src/`:
  - `src/config.js`: Google client ID and API key.
  - `src/core.js`: calculations and reading and writing Excel.
  - `src/ui.js`: the page behaviour, Google Drive, and saving.
  - `src/styles.css`: the look, including phone sizes.
  - `index.html`: the layout.
- Refresh the browser after each change.

## Use Google Drive while developing

Google sign-in doesn't work when you open `index.html` from a file path, and VS Code's preview address isn't registered with Google either. Run the page through the local server instead:

1. Run `npm run serve`.
2. Open http://localhost:8080 in Chrome or Edge.
3. In Google Cloud Console, add `http://localhost:8080` to the OAuth client's **Authorized JavaScript origins**, and add `http://localhost:8080/*` to the API key's **Website restrictions**. Save, then wait a few minutes.

Change the port with the `PORT` environment variable if 8080 is in use.

## Build the single-file version

Run `npm run build`. This creates `dist/box-reel-calculator.html`, one file with everything inside. Upload it (renamed to `index.html`) to a web host, such as Vercel or Netlify, to use Google Drive.

## Deploy to Vercel

One-time setup:
1. Install the Vercel CLI: `npm install -g vercel`.
2. Run `vercel login` and finish sign-in in the browser.
3. Run `vercel link` in this folder and choose the existing **box-and-reel-calculator** project, so the web address stays the same.

Each time you change the app, run `npm run deploy`. It builds the page, copies it to `deploy/index.html`, and uploads it to Vercel. The command prints the live address when it finishes. Vercel Git deployments use `vercel.json` to run the same build and serve `deploy/`.

## Run the tests

Run `npm test`. It builds the single file and runs the tests in `tests/`.

## Project layout

```
index.html              the page layout (open this while developing)
src/config.js           Google settings
src/core.js             calculations and Excel reading and writing
src/ui.js               page behaviour, Google Drive and saving
src/styles.css          styles
vendor/                 the SheetJS Excel library (Apache 2.0, see the licence file)
scripts/build.js        builds dist/box-reel-calculator.html
tests/                  automated tests and a sample file
dist/                   the built single file (created by npm run build)
```

## Google Drive setup

Set `GOOGLE_CLIENT_ID` and `GOOGLE_API_KEY` in `src/config.js`. Google sign-in only works when the page is opened from the web address that you registered in Google Cloud Console. It doesn't work from a file on your computer. Saving to this device always works.

## Files and the formulas

The Excel file has one row per box. Its calculated columns are live Excel formulas, so the workbook still recalculates if you change a value. Rows saved before the liner and flute columns existed keep their saved REST value.
