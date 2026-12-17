# P&O Reception

Web app for the P&O reception (registration, visits, assessments, device work, appointments, referrals, status, reports).
It works offline: data is kept in the browser and sent to Firebase (Firestore) when the internet is back.

**No patient data is stored in this repository.** It holds only the app code. The data lives in Firebase, protected by `firestore.rules`.

- `docs/` = the built app that GitHub Pages serves.
- `src/` = code (`logic.js` rules, `db.js` Firebase, `app.js` screens). `public/` = page, styles, `config.js` (Firebase settings, not secret).
- Build: `npm install && npm run build`, then copy `dist/` to `docs/`. Tests: `npm test`.
