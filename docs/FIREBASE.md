# Live system on Firebase

Project: `raajply-ac7ff` · region `asia-south1` (Mumbai)

| Part | Service |
| --- | --- |
| Website and software | Hosting (`public/`) |
| API and business rules | Cloud Function `api` (`functions.js` → `server/`) |
| Data | Firestore (`server/firestore.js`) |
| Staff logins | Authentication, email and password |

## How it works

- **Browsers never touch the database.** `firestore.rules` refuses everything; all access goes through the API, which checks the person's role on every call.
- **Each save is one transaction.** If two people save at once, the second is checked again on the new data, so stock cannot be oversold and invoice numbers cannot repeat.
- **Nothing is deleted.** The data layer refuses to remove records; corrections are new entries.
- **Demo features are off:** no role picker, no data reset, no made-up IRN or e-way bill numbers.

## First set-up

1. Firebase console → **Firestore Database** → create, Standard edition, production mode, location **asia-south1**. This cannot be changed later.
2. **Authentication** → Sign-in method → turn on **Email/Password**.
3. Project settings → add a **Web app** (no Hosting or Analytics needed) to get the web API key.
4. Create `.env.raajply-ac7ff` in this folder. It is not committed:
   ```
   ERP_OWNER_EMAIL=<the Managing Director's email>
   ERP_WEB_API_KEY=<web API key>
   ```
5. `scripts/deploy-live.sh` (see `docs/FACTORY.md` for the settings file it needs)
6. Authentication → Users → **Add user** with the owner's email and any long password.
7. Open `/app`, type that email, tap **First time here, or forgot your password?** and follow the emailed link. The first sign-in creates the Managing Director account. The emailed link is what proves the address, so this step cannot be skipped.
8. In the software: Company settings (GSTIN, address, opening bank and cash), then Masters (rates, suppliers, distributors), then Users & history → **Add user** for staff.

Also turn on before real use: a daily Firestore backup, database delete protection, and a billing budget alert.

## Tests

```bash
npm test             # demo version
npm run test:cloud   # live version on local emulators (needs Firebase CLI and Java 21); never touches the real project
```

## Limits to know about

- A server that starts cold reads the whole database into memory. Fine for the first year or two at this size; after that, closed years should be archived.
- A new collection must be added to the list in `server/firestore.js`, or saving fails on purpose.
