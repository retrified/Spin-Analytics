# Staffline coach guide

[Back to project overview](../README.md)

## Quick start

1. Download the files together and open [`Pitcher_Tracker.html`](../Pitcher_Tracker.html) in your browser.
2. Select the synthetic CSV in `demo/` or upload your own session CSVs.
3. Select **Four-seam** and choose **Jack Holloway** to see how Staffline
   flags a 2.6 mph drop at similar effort. Compare **Tyler Brooks**, whose latest
   outing is ungraded because there are too few similar-effort outings.

No account or server is needed. The app processes CSVs in your browser.
Only enable local roster saving on a trusted device. Keep the original CSVs.
The import screen shows whether the roster is saved or only in the current
tab. If browser storage is full, the prior saved roster stays intact and the
current import can still be analyzed, but unsaved pitches disappear on
reload. Keep the source CSVs and use **Retry roster save** if storage becomes
available. If another tab changed the saved copy, retain the CSVs and reload
before saving again. Browser storage is not a backup.

## Coach Inbox

Open Staffline, import CSVs (or choose **Try sample data**), then pick a
named pitch type in **Coach Inbox**. Each pitcher is reviewed on their latest
imported date. The default **Needs attention** view shows velocity flags and
ungraded outings separately. Use **All pitchers** to include graded outings
with no drop flagged. Missing effort, incomplete baselines, and uncertain
identities are review holds, not healthy or poor outcomes.

Flag cards show the current average, reported effort, comparable baseline,
and sample counts. Open **Pitcher history** for the details. Pick a saved
coach plan on an eligible card, then follow **Open drafts** to preview and
open the individual email. No emails are sent automatically. For a sample
walkthrough, use **Try sample data**: Jordan Lee is flagged,
Casey Brooks needs review, and Alex Rivera appears under **All pitchers**.

## CSV format

Use the [blank template](../templates/bullpen.csv), or see the examples in
`samples/`. Each row is a pitch. Use YYYY-MM-DD dates, mph, RPM, and a
unique pitch number within each session. Mark perceived effort with a whole
number from 1 to 100 in `effort_pct`; leave it empty if unknown. Use
effort on every imported pitch; partial or conflicting effort leaves the bullpen
ungraded and out of future flag baselines. Keep warm-ups separate from working
pitches (for example, use a separate warm-up session ID or import a working-only
copy you’ve verified). Staffline never guesses which pitches are warm-ups or
fills in missing effort. To correct previously imported
records, clear the roster and re-import your corrected source files.

A severity flag compares the same pitcher and pitch type against the median
of up to three prior dates within 10 effort percentage points. The current
session and each baseline session must contain at least five usable pitches,
with at least two baseline dates. A no-grade result is not evidence that
the session was good or bad. Raw trends remain visible. Velocity flags are
not injury assessments or judgments of overall pitching quality.

## TrackMan Baseball imports

Upload a pitch-by-pitch CSV exported from TrackMan Baseball without renaming
its columns. Staffline reads `PitchNo`, `Date`, `Pitcher`, `RelSpeed`,
and `SpinRate`. Local dates take priority over UTC, and a session or game ID
keeps same-day outings separate. A meaningful manual pitch tag takes priority
over an automatic tag. A pitch with missing spin still counts toward velocity.

Before selecting files, choose the TrackMan export's release-speed units.
The tracker defaults to mph and converts km/h or m/s when selected. Import
files with different units in separate batches. This choice never changes
Staffline-format CSVs, which use mph. If the CSV has no `effort_pct`,
trends still work, but effort-based grades are withheld.

TrackMan profiles are grouped by the exported `PitcherId` and `PitcherTeam`
when present, not merged by display name. A consistent ID and team keep
spelling variants together; different IDs or team codes stay separate.
ID-less TrackMan rows still show name-based trends, but practice-plan drafts
are held when the ID is absent or a name matches multiple roster entries.
An exported ID is not a universal identifier. Check the source records before
correcting or joining them. If upgrading a saved roster imported with an older
version, clear it and re-import the original files to restore TrackMan IDs.

Summary PDFs and leaderboards are not pitch-by-pitch CSV exports. See the
[TrackMan V3 field glossary](https://support.trackmanbaseball.com/hc/en-us/articles/5089413493787-Radar-Glossary-Of-V3-Terms).

## Coach practice plans and drafts

In **Practice plans**, type/paste a plan or load a plain-text `.txt` file.
Save up to three options each for **No flag**, **Mild**, **Notable**, and
**High**. Include the workload and intensity in the plan itself. Plans can be
edited or removed and are saved in this browser, separately from roster data.
Use a trusted device and keep the original plans; browser storage is not a backup.

Select a named pitch type, then open **Send plans**. Choose one plan per
pitcher where the latest date has a usable flag. The tracker holds missing or
conflicting data, older flags, and multiple same-day sessions for coach review.
A velocity flag alone does not prescribe a workload. Check in with the player
before selecting a plan. Draft selections reset on roster or pitch-type changes
and are not stored across reloads.

For email, choose a plan for a player on your imported roster. In **Send plans → Player emails**, enter one address and confirm that it is correct and the
player has agreed to receive plans. **Open email draft** pre-fills your default
mail app with only the player's address, subject, and plan text. Review it
there and press Send yourself. Browser mode does not send or track delivery. If the email app doesn't open or the plan cannot be
prefilled, select and copy the provided email text into your email app.
### Saved roster emails

On a trusted device, turn on roster saving under **Data & settings**, then
open **Roster emails**. Select a player by ID, confirm
their identity, email and opt-in, then save. Use the same entry to update the
address, or **Remove saved email** to delete it. Saved emails don't sync, and
clearing the roster or turning off Remember removes them from this browser.

TrackMan requires both `PitcherId` and `PitcherTeam`. In a standard
CSV, optionally add an `athlete_id` column and use the same unique text ID
for that player across sessions. Don't reuse IDs for other players. No address
is saved or prefilled on a name alone. Ambiguous matches and changed display
names won't prefill an existing saved address. Reconfirm before saving again.

Selecting a plan for a matching player prefills the address, but the coach
still checks permission for each draft and sends in their own email app.
Unsaved edits in the draft do not change the roster contact. Sample mode
does not show or save contacts.

Choose **Try sample data** to try plan selection for Jordan Lee. All sample-mode drafts are marked synthetic.

## Build and test

Run `npm test` from the directory containing Staffline. Tests cover
CSV imports, duplicate records, historical comparisons, severity flags, and the coach plan workflow.
Use only synthetic data in this public repository. Keep the legacy Python
program until the new tracker has a verified release and migration plan.

## Staffline Windows preview

Staffline is the desktop name for the Pitcher Tracker. The unsigned preview
targets 64-bit Windows. Install using the setup executable and open Staffline
from the Start menu. In the app, turn on **Save roster and sessions on this PC**,
then import your first batch. Add new exports to the same roster as they arrive;
you do not have to reload previous CSVs. The existing duplicate detection still
applies. Confirm the save status before closing. CSV is still the input format;
direct device uploads and manual session entry are not part of this preview.

The Windows app stores imported pitches, opted-in contacts, and saved plans
in its local per-user app data. It does not send them to a server. The browser
version has its own storage and does not migrate automatically. Keep your source CSVs and periodically use **Backup and restore**.
Use a trusted Windows profile; app data files are not
encrypted by Staffline. Turning off roster saving removes the saved roster and
its contacts; saved plans are separate. The Windows installer is a test build,
not a signed release for distribution to teams.

Build on Windows with Node.js 24: `npm ci`, `npm test`, then
`npm run build:win`. The executable is in `dist/`. To test on a clean Windows
machine, use the synthetic roster in `demo/`: import it, close and reopen the
app, import the same file to check duplicate handling, and verify a saved plan
persists. Do not send an email during a smoke test.

### Coach-confirmed email (Windows preview)

In **Send plans → Set up Gmail sending on this PC**, set a Gmail sender
using a Google app password (not the account password). Google may require
2-Step Verification and may not offer app passwords for some accounts:
https://support.google.com/accounts/answer/185833
The app password is session-only and is not in roster files or logs. The
desktop app talks directly to Gmail over TLS when you confirm a send. The
browser tracker still opens a draft in the default email application.

For a sample, add a **Private test player** with the same address as the sender,
confirm opt-in, save, then preview and confirm the sample. It is separate from
the main roster. An optional local setup JSON has format
`{"format":"staffline-test-player-v1","name":"Example","email":"player@example.test"}`;
loading the file fills the inputs, but does not give consent or send anything.

For a real player, choose the practice plan, verify the recipient and opt-in,
review the preview, and press **Review and send email**. A final dialog names
the sender, recipient and exact message. No batch or automatic sends. Gmail
acceptance does not prove inbox delivery. Staffline stores only message
fingerprints and outcomes for duplicate protection; if delivery is uncertain,
check Gmail Sent rather than retrying. The existing draft/copy path remains
available. App testing uses fake recipients and a mocked SMTP transport, without
sending live mail.

### Desktop: back up and restore this PC's saved data

Open **Data & settings → Local storage → Backup and restore**. **Save backup** saves a
`.staffline-backup` file with your saved roster, pitch history, and practice
plans. Keep it somewhere private: it contains athlete names and pitch data.
It does not contain saved roster emails, the private test player, mail history,
or Gmail credentials. Save any unsaved imports or plan edits first.

On another PC with the feature, choose **Restore backup** and review the
counts before continuing. Restore replaces, rather than merges, the saved
roster and plans. If you already have saved data, Staffline asks you to save a
recovery copy first; cancelling leaves the current data alone. Existing roster
emails are removed on restore and must be added and verified again. The private
test player and email-send history on that PC are not replaced. Keep your source
CSV files until you've verified the backup can be reopened.
