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

## Reviewing the staff

Use **Import CSV** from anywhere. Use **Settings → Import options** first
if your TrackMan export is not in mph. Imports with notes open Settings
and automatically expand the import notes; clean imports from the top
button return you to the staff.

Pick a pitch type above the roster. The staff lists the latest outing per
pitcher, with the highest flags first, then ungraded outings, then outings
with no drop flagged. Open a pitcher to see why they were flagged, view their
chart, or expand **Session numbers**. With **All pitch types**, Staffline
shows trends only. For a demonstration with no team data, choose **Try sample
data** on an empty roster.

## CSV format

Use the [blank template](../templates/bullpen.csv), or see the examples in
`samples/`. Each row is a pitch. Use YYYY-MM-DD dates, mph, RPM, and a
unique pitch number within each session. Mark perceived effort with a whole
number from 1 to 100 in `effort_pct`; leave it empty if unknown. Keep a
single effort column and one header for each recognized field. Staffline
rejects files with repeated recognized headers or competing aliases for the same
measurement or identity (such as velocity and velocity_mph). TrackMan’s
separate date, session/game and manual/automatic pitch-tag fallback fields
remain supported. Do not mix Staffline athlete_id with TrackMan PitcherId.
A header-only file is also rejected.
Other valid files in the same import batch are still added. Use
effort on every imported pitch; partial or conflicting effort leaves the bullpen
ungraded and out of future flag baselines. Keep warm-ups separate from working
pitches (for example, use a separate warm-up session ID or import a working-only
copy you’ve verified). Staffline never guesses which pitches are warm-ups or
fills in missing effort. To correct measurements on already imported pitches, use
**Settings → Use a corrected CSV**:

1. Set the correct TrackMan speed units before choosing the file.
2. Match each pitch by stable player ID, date, explicit session or game ID,
   and pitch number. TrackMan needs both `PitcherId` and `PitcherTeam`;
   Staffline CSVs need `athlete_id`. Unmatched or repeated rows stop the preview.
3. Review old and new velocity, spin, and pitch tags. Apply the changes only
   after you verify the source. Up to 250 changed pitches can be reviewed per file.

This tool updates measurements only. Blank spin or pitch tags do not erase
existing values. Effort, roster emails, identities and unrelated history
are preserved. New or renumbered pitches are not corrections. Import new
pitches normally.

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

## Assigning practice plans

A **flag** answers “How far below baseline was this outing?” A **trend**
answers “How did the last three comparable averages move?” Neither determines
the player's workload. Talk with the player about the setting and intent.

Staffline compares the latest outing with the two most recent qualifying
dates from the baseline. If two earlier sessions on one date both qualify,
that date is skipped. The flag can use a third earlier date, shown separately.
The full history chart includes all outings for the selected pitch, including
those that could not be graded.

| Measured trend | Rule using unrounded mph | Example |
| --- | --- | --- |
| Rising | Both steps increase by at least 0.25 | 89 → 90 → 91 |
| Falling | Both steps decrease by at least 0.25 | 92 → 91 → 89 |
| Steady | The three averages span less than 0.5 | 91 → 90.8 → 91.1 |
| Mixed | Any other pattern, including a single sharp drop after a flat pair | 91 → 91 → 88 |

The flag uses drops of at least 0.5 mph for **Mild**, 1.0 for **Notable**
and 2.0 for **High**. Smaller drops and increases show **No flag**. These
thresholds are coaching conventions. A mixed trend can carry a High flag.

### From the roster to a player's plan

1. On a trusted device, turn on roster saving in the plan editor or under
   **Settings → Local storage** to keep assignments after closing Staffline. Without it, pitches,
   assignments and notes last only for this session.
2. Select a named pitch type. Choose **Needs plan** to work through eligible
   outings or **Needs review** to investigate missing data, ambiguous players
   and changes to a previous comparison. Search by name or displayed ID. Use
   **All trends** to narrow the roster by measured direction. The counts and
   **Next unassigned** follow your trend and search filters.
3. Open a pitcher. Check the comparable dates, averages, efforts and baseline.
   **Coach’s read** starts at the measured trend. Change it to record your
   judgment without changing the CSV, the measured trend or the flag.
4. Select an editable starter, your own template or **Custom plan**.
   Set the workload and cues in **Player instructions**. Optionally choose a
   practice date on or after the outing and add a **Private coach note**.
5. Select **Assign plan**. Use **Next unassigned** to continue through eligible
   pitchers or **Review email** to check the player-facing text. An assignment
   is a local record. It does not indicate a send, delivery or completion.

For missing or conflicting CSV effort, **Create manual plan** is available
when the pitcher has a stable roster identity and a single latest outing.
Choose a saved template yourself or write a custom plan. The app makes no
recommendation, labels it **Coach observation · No measured trend**, and
keeps the outing under **Needs review**. Email still requires a separately
reviewed draft, a verified recipient and consent. A manual plan has no
measured baseline or follow-up comparison.

Each pitcher has one assignment for the outing across all pitch types. When
viewing a different pitch, return to the original pitch to review the email,
or explicitly replace the plan using the new comparison. **Edit plan** and
**Remove** affect the current assignment only. Confirming replacement changes
its saved instructions and note. Previously sent messages cannot be updated.

Importing a newer outing moves the prior plan to **Plan history**. Open it
with the same pitch selected to see the next comparable average and effort
on or after the planned practice date. This comparison requires an unchanged
source comparison and a single qualifying follow-up session on that date.
It does not establish that the player completed the plan or that it caused
the change.

Changes to session averages, pitch counts, efforts or comparison dates can make
a plan outdated. Review the prior text in history, then replace or remove it.
The old plan cannot be emailed from that view. Switching pitchers, importing
or changing pitch type clears email consent. Staffline asks before discarding
unsaved edits to player instructions.

### Reusable templates

In **Practice plans**, type or paste a plan, or load a plain-text `.txt` file.
Save up to three options each for **No flag**, **Mild**, **Notable** and
**High**. Choose **Any trend** or target a particular coach read. Matches for
both flag and read appear first, then same-flag general templates, starters
and other saved options. You can choose another option regardless of the
suggested match. Changes for one player do not edit the template, and editing
a template leaves recorded assignments intact. The library saves separately
from the roster, including while trying sample data.

### Reviewing email

Open **Review email** under the assigned plan. Only the greeting, plan
name, optional practice date and player instructions go into the message.
Keep private context in **Private coach note**. Enter one address and confirm
the player agreed to receive plans. **Open email draft** fills your default
mail app. Review the message there and press Send yourself. Browser mode
does not send or track delivery. Use **Copy text** for long instructions or
if the email app cannot open.

### Saved roster emails

On a trusted device, turn on roster saving under **Settings**. From a player’s assigned plan, open **Review email**, verify the player’s identity and address and confirm opt-in, then choose **Save email for future plans**. You remain on the player’s plan; saving never sends an email and you must reconfirm before sharing it. To change a saved address, edit the field and use **Update saved email**. You can also manage contacts in **Settings → Roster emails** by stable player ID. Use the same entry to update the
address, or **Remove saved email** to delete it. Saved emails don't sync, and
clearing the roster or turning off Remember removes them from this browser.

TrackMan requires both `PitcherId` and `PitcherTeam`. In a standard
CSV, optionally add an `athlete_id` column and use the same unique text ID
for that player across sessions. Don't reuse IDs for other players. No address
is saved or prefilled on a name alone. Ambiguous matches and changed display
names won't prefill an existing saved address. Reconfirm before saving again.

Assigning a plan for a matching player prefills the address, but the coach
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

The Windows app stores saved pitches, assignments, coach notes, contacts and templates
in its local per-user app data. It does not send them to a server. The browser
version has its own storage and does not migrate automatically. Keep your source CSVs and periodically use **Backup and restore**.
Use a trusted Windows profile; app data files are not
encrypted by Staffline. Turning off roster saving removes the saved roster and
its contacts, assignments and notes from disk. Saved templates are separate. The Windows installer is a test build,
not a signed release for distribution to teams.

Build on Windows with Node.js 24: `npm ci`, `npm test`, then
`npm run build:win`. The executable is in `dist/`. To test on a clean Windows
machine, use the synthetic roster in `demo/`: import it, close and reopen the
app, import the same file to check duplicate handling, and verify a saved plan
persists. Do not send an email during a smoke test.

### Coach-confirmed email (Windows preview)

In **Settings → Set up Gmail sending on this PC**, set a Gmail sender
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

For a real player, assign the plan, open **Review email**, verify the recipient and opt-in,
review the preview, and press **Review and send email**. A final dialog names
the sender, recipient and exact message. No batch or automatic sends. Gmail
acceptance does not prove inbox delivery. Staffline stores only message
fingerprints and outcomes for duplicate protection; if delivery is uncertain,
check Gmail Sent rather than retrying. The existing draft/copy path remains
available. App testing uses fake recipients and a mocked SMTP transport, without
sending live mail.

### Desktop: back up and restore this PC's saved data

Open **Settings → Local storage → Backup and restore**. **Save backup** saves a
`.staffline-backup` file with your roster, pitch history, assignments, coach notes and templates.
Keep it private. Version 0.2 reads older version 1 backups and new version 2 or 3 files.
Version 3 stores excluded outings. Older builds cannot restore new backup formats
and may ignore newer fields if they load the same live roster. Before upgrading,
keep a backup from the old build and the original CSVs. Do not downgrade a modified
roster. In-place upgrades carry saved contacts on the same Windows profile;
portable backups intentionally omit them.
It does not contain saved roster emails, the private test player, mail history,
or Gmail credentials. Save any unsaved imports or plan edits first.

On another PC with the feature, choose **Restore backup** and review the
counts before continuing. Restore replaces, rather than merges, the saved
roster and plans. If you already have saved data, Staffline asks you to save a
recovery copy first; cancelling leaves the current data alone. Existing roster
emails are removed on restore and must be added and verified again. The private
test player and email-send history on that PC are not replaced. Keep your source
CSV files until you've verified the backup can be reopened.
