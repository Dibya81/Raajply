# Factory app (`/app`)

Three pages: **Production** (orders, pressing report, godown, workers, section reports, expenses), **Finance** (sales entry, orders, compare, money in and out, who owes us, journal and ledger, analytics) and **Admin** (everything, plus print, logins, machines, settings).
The earlier, bigger version is at `/classic`.

## How it fits together

- Every save goes through `save()` in `server/factory/index.js`: it writes the record, the log and the alerts for the other roles. Pages ask `/api/f/pulse` every 10 seconds and read again when something changed.
- An order keeps what was ordered. Each bill (`a.sales`) is one delivery with its own challan number, and what is left is worked out from them. The bill never mentions it. Bills with the same challan number and party as a line in the sheet are counted once, from the app.
- A pressing report written in the app is left out when the sheet has the same day, press and contractor.
- `ledger.js` writes the journal from bills, payments, expenses and attendance, always with equal debit and credit.
- `public/factory/slips.js` holds the paper formats of the sheet. Printing uses the browser.
- Production and Finance must give a name and a location to enter, and again every 12 hours; the server refuses without it. Browsers do not give a phone's IMEI or serial number, and a location can be faked by someone determined, so PINs are still what keeps strangers out.
- Phone notifications use the Web Push standard (`push.js`), with keys made by the server itself.
- The app is the book since 25 December 2026. The Google Sheet is no longer read; only its lists (items, sizes, parties and so on) stay. To read it again, set `FACTORY_SHEET_ID`; it is then read while someone has the app open.

## Data

- When a Google Sheet is set, it is read every minute while someone uses the app. Nothing is ever written to it.
- What people type is saved in `data/factory/` on a computer, and in Firestore (the `FACTORY_BOOK` collection, and `factoryFiles` for photos) on Firebase.
- Each entry belongs in one place: the sheet or the app, never both.
- There is no sample data.

## Settings

Put these in a file called `.env.factory-live` next to `functions.js`. It is not in Git, and must never be: this repository is public.
Deploy with `scripts/deploy-live.sh <firebase account email>`.

| Name | What it does |
|---|---|
| `FACTORY_SHEET_ID` | The Google Sheet to read (the long code in its address) |
| `FACTORY_OPEN_UNTIL` | Not used with `FACTORY_WEB_KEY`. `YYYY-MM-DD`. Until the end of that day people choose a role and enter without a PIN. Afterwards every role needs a PIN |
| `FACTORY_LINK_KEY` | Not used with `FACTORY_WEB_KEY`. With it, only a device that opened `/app?k=<key>` may enter without a PIN |
| `FACTORY_SETUP_KEY` | Only a device that opened `/app?k=<key>` may choose Admin's email, until Admin has entered once |
| `FACTORY_WEB_KEY` | The web API key of the Firebase project. Switches on the logins below |
| `FACTORY_URL` | The page the password email leads back to |
| `FACTORY_BOOK` | The Firestore collection the app writes in. Another name starts an empty book and keeps the old one |

Firestore also keeps a copy of everything from before the first change of each day, in the collection with `Backups` after its name.

### Logins

1. Open the private link `/app?k=<key>` and write Admin's email. Firebase sends a link to choose a password. This works until Admin has entered for the first time.
2. Admin enters, then sets the passwords of Production and Finance in Settings.
3. Forgot password on the Admin login, or Settings, sends a reset link to the same email. A new password signs every Admin phone out within a minute.

Admin's password is kept by Firebase Authentication, the other two as salted hashes in the database. Emails: one a minute, 20 a day.

### The password email

Firebase sends it. Its text is `docs/email/password.html`, copied into the password reset template of the Firebase project. The link opens `/app/password` (`public/factory/password.js`), which is the action address set there.
