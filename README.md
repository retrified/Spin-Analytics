# Staffline

A local-first workspace for pitching coaches. Import bullpen CSVs, see who
needs a closer look, and send plans only after a coach reviews them.

![Staffline overview showing a velocity flag and an ungraded outing in a synthetic roster](docs/staffline-overview.webp)

## Try it

Download the repository as a ZIP, extract it, and open
[`Pitcher_Tracker.html`](Pitcher_Tracker.html). Choose **Try sample data** to
see a velocity flag and an ungraded outing without importing anything. No
account is needed. For Windows preview builds, use the artifact from a
successful [Windows build](https://github.com/retrified/Spin-Analytics/actions/workflows/windows-preview.yml).

| Screen | What to do there |
| --- | --- |
| **Overview** | Review each pitcher’s latest outing for one pitch type. |
| **Pitchers** | Compare the staff, then drill into a pitcher’s history and effort. |
| **Practice plans** | Save up to three reusable plans per velocity flag. |
| **Send plans** | Check the player, recipient, and message before sending. |
| **Data & settings** | Import TrackMan or Staffline CSVs, manage roster emails, and back up the Windows app. |

Effort comes from the CSV, not from a setting in the report. Missing effort or
an insufficient baseline stays ungraded. A velocity flag is not an injury
assessment. Rosters and plans stay on the local device, and the app never sends
email automatically.

## Files and docs

- [Coach guide](docs/coach-guide.md): CSV details, flags, email setup, and recovery.
- [CSV template](templates/bullpen.csv) and [synthetic demo](demo/): no real athlete data.
- [Desktop app](desktop/), [tracker logic](tracker.js), and [shared styles](staffline.css).
- [Original Python prototype](Spin.py), kept for reference.

## Development

Run `npm test` for the tracker and desktop tests. For the desktop app,
run `npm ci` then `npm start`. On Windows, `npm run build:win` creates the
unsigned x64 installer. The GitHub workflow installs and smoke-tests it with
synthetic data.
