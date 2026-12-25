# Universal Fantasy League (UFL) – Starter

This is the first implementation foundation: branded player login, player dashboard shell, an admin login/player-management page, Vercel player-login API, and admin player-management API.

## Important setup sequence

1. Create a **new Firebase project** named `universal-fantasy-league` (or a similar available project ID).
2. Register a Firebase Web App and copy its configuration into `app.js`.
3. Enable **Authentication → Sign-in method → Anonymous**. This is used only to establish the client session after the server has verified the player's 4-digit code. The server creates a Firebase custom token for the player.
4. Create a Firebase service account and store its full JSON securely as the Vercel environment variable `FIREBASE_SERVICE_ACCOUNT_JSON`. Never put it in GitHub or frontend code.
5. In Firebase Authentication, create the administrator account. After the first admin account is created, set its custom claim to `{ "admin": true }` using a one-time trusted Admin SDK script. Do not make admin status a client-editable field.
6. Deploy this project to Vercel. Set `ALLOWED_ORIGIN` to the exact GitHub Pages/custom-domain origin.
7. Replace `YOUR-VERCEL-PROJECT.vercel.app` in `app.js` with the deployed Vercel URL.
8. Deploy the static files (`index.html`, `admin.html`, `styles.css`, `app.js`, `admin.js`, `assets/`) to GitHub Pages. The admin page will be available at `/admin.html`.

## Security notes

- Player codes are hashed with per-player random salts; raw codes are never stored.
- Admin APIs require a verified Firebase ID token with an admin custom claim.
- The four-digit code has a small search space. Before real use, add persistent rate limiting / lockouts and audit logging to the login API, and use HTTPS only.
- The initial login API intentionally returns a generic error for unknown names and incorrect codes.
- Do not launch the live league until the rate limiting and admin interface are completed and tested.

## Firestore collection – `players`

Each player document contains:
- `name`
- `normalizedName`
- `codeSalt`
- `codeHash`
- `active`
- `createdAt`
- `lastLoginAt`

Future collections will include `matches`, `predictions`, `results`, and `settings`.


## Admin custom claim bootstrap

Create the first admin user in Firebase Authentication (Email/Password). Then run this one-time script locally in a trusted Node.js environment with Firebase Admin SDK credentials:

```js
const admin = require("firebase-admin");
admin.initializeApp({ credential: admin.credential.cert(require("./service-account.json")) });
const user = await admin.auth().getUserByEmail("YOUR_ADMIN_EMAIL");
await admin.auth().setCustomUserClaims(user.uid, { admin: true });
console.log("UFL admin claim assigned.");
```

Do not commit `service-account.json`. Sign out and sign back in after assigning the claim.

The first admin page supports adding and listing players. Player editing, deactivation, persistent login throttling, and audit logging are follow-on tasks before production launch.
