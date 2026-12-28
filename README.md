# Staffline

A local-first workspace for pitching coaches. Compare bullpen output at similar
effort, record your read of the trend and assign an individual practice plan.
The roster separates pitchers who need a plan from those who need a data check.

![Staff roster with a plan assigned to Jordan Lee and two pitchers awaiting decisions](docs/staffline-overview.webp)

## Try it

Download the repository as a ZIP, extract it, and open
[`Pitcher_Tracker.html`](Pitcher_Tracker.html). Choose **Try sample data**, then
open **Jordan Lee**. His comparable four-seam averages fell from 92 to 91
to 89 mph. Choose a plan, change the instructions, then click **Assign plan**.
Use **Next unassigned** to contrast Alex Rivera’s rising trend. Sample
assignments stay separate from your roster. No account is needed.

For Windows preview builds, use the installer artifact from a
successful [Windows build](https://github.com/retrified/Spin-Analytics/actions/workflows/windows-preview.yml).

| Screen | What to do there |
| --- | --- |
| **Staff** | Filter by measured trend and assignment status, review a pitcher’s comparable outings, customize a plan and optionally review the email. |
| **Practice plans** | Save up to three templates per velocity flag and tag them by trend. |
| **Settings** | Manage import options, saved roster emails, Gmail setup, and Windows backups. |

On a trusted device, enable **Settings → Local storage** to keep assignments,
notes and pitches across sessions. Without roster saving, they disappear on
reload. Saved templates are separate. Assigning a plan never sends a message.
Save a verified player email directly in the assigned plan’s **Review email** section
when roster saving is on; the next plan prefills the address but still requires review.

Effort comes from the CSV, not from a setting in the report. Missing effort or
an insufficient baseline stays ungraded. When the latest outing has missing
or conflicting effort, a pitcher with a stable roster ID and one identifiable
session can still receive a manual plan. Staffline labels it **Coach observation
· No measured trend**, makes no recommendation, and keeps the outing in
**Needs review**. The coach chooses the workload.

**Different throwing setups:** If a coach verifies that a net pitch-design
outing should not be compared with catcher bullpens, use **Exclude from
comparisons** in the latest outing or in Session numbers for an earlier
outing. This requires an unambiguous stable pitcher ID and named session.
The choice affects every pitch type in that exact outing. Raw pitches stay
visible, but the outing receives no measured flag, contributes no baseline,
and cannot be a measured plan follow-up. Coaches may still assign a manual
plan. Include it again to undo the choice. Staffline never guesses the setup
from speed or a session label. Saving the roster preserves the exclusion,
including through CSV corrections and appending pitches. Backups with
excluded outings require version 3; retain a pre-update backup and do not
open a modified roster in an older Staffline build.

## Files and docs

- [Coach guide](docs/coach-guide.md): CSV details, flags, email setup, and recovery.
- [CSV template](templates/bullpen.csv) and [synthetic demo](demo/): no real athlete data.
- [Desktop app](desktop/), [tracker](tracker.js), [trend and assignment rules](planning.js), and [shared styles](staffline.css).
- [Original Python prototype](Spin.py), kept for reference.

## Development

Run `npm test` for the tracker and desktop tests. For the desktop app,
run `npm ci` then `npm start`. On Windows, `npm run build:win` creates the
unsigned x64 installer. The GitHub workflow installs and smoke-tests it with
synthetic data.
