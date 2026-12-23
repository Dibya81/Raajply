# Factory app (`/app`)

Three pages: **Production** (orders, workers, godown, expenses), **Finance** (compare, money in, money out, who owes us) and **Admin** (everything, machines, PINs).
The earlier, bigger version is at `/classic`.

- The factory's Google Sheet is read every 5 minutes while someone uses the app. Nothing is ever written to it.
- What people type is saved in `data/factory/` on a computer, and in Firestore (`factory`, `factoryFiles`) on Firebase.
- Each entry belongs in one place: the sheet or the app, never both.
- There is no sample data.

## Settings

Put these in a file called `.env.factory-live` next to `functions.js`. It is not in Git, and must never be: this repository is public.
Deploy with `scripts/deploy-live.sh <firebase account email>`.

| Name | What it does |
|---|---|
| `FACTORY_SHEET_ID` | The Google Sheet to read (the long code in its address) |
| `FACTORY_OPEN_UNTIL` | `YYYY-MM-DD`. Until the end of that day people choose a role and enter without a PIN. Afterwards every role needs a PIN |
| `FACTORY_LINK_KEY` | With it, only a device that opened `/app?k=<key>` may enter without a PIN |
| `FACTORY_SETUP_KEY` | During the open days, only a device that opened `/app?k=<key>` may set PINs |

Firestore also keeps a copy of everything from before the first change of each day, in `factoryBackups`.

Set the PINs in Admin, Logins and lists, before `FACTORY_OPEN_UNTIL` ends.
If nobody set one in time, move the date forward, deploy, set the PINs, and move it back.
