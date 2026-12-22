# Punjab Krishi Bhandar — Offline-first PWA MVP

A responsive, installable web app prototype for the agricultural shop. Interface theme: green + beige. Supports English/Bengali UI switching.

## Included in this build
- Dashboard overview for sales, estimated gross profit, customer balances, supplier balances, stock valuation, low-stock and expiry alerts
- Product catalogue with brand, category, composition, pack, stock, purchase/selling price, minimum stock, batch, expiry, HSN and GST rate
- Sale confirmation with customer selection, Cash Memo/GST Invoice format selection, Paid/Udhar settlement, quantity, discount, basic intra-state CGST/SGST calculation and stock deduction
- Browser print dialog for bill printing (save to PDF from the print dialog)
- Customer and supplier profiles
- Customer Udhar balance and partial payment recording
- Purchase entry with supplier, quantity, batch/expiry, cost, pending/paid status and stock increase
- Shop expense records and estimated gross/net profit report
- Crop observation notebook (not automated diagnosis)
- Shop profile settings
- JSON backup/restore and CSV export
- PWA manifest and service worker shell caching for app loading offline
- Local browser storage

## Important limitations
This is an offline/local-data MVP, not a production-ready accounting or tax system. It does **not** yet implement cloud login or cross-device sync, conflict resolution, encrypted backup, multi-line cart, robust batch ledger/FIFO costing, returns, OCR/photo extraction, barcode lookup, verified crop recommendations, or validated GST compliance. GST invoice calculation currently assumes intra-state CGST+SGST split and uses the product GST rate; verify applicable tax and invoice requirements with an accountant before using for official invoicing.

Data stays in the browser/device that is being used. Clearing browser data, losing the device, or using a different device can result in missing records. Export backups regularly. Do not use this prototype as the sole ledger for the shop until cloud sync and backups are implemented and tested.

## Run locally
Serve this folder over localhost or HTTPS (needed for full PWA install/service-worker behavior):

```bash
python -m http.server 8000
```

Then visit `http://localhost:8000`.

## Install
- Android: open the HTTPS-hosted app in Chrome → menu → Install app / Add to Home screen.
- iPhone: open the HTTPS-hosted app in Safari → Share → Add to Home Screen.
- Windows: open in Edge/Chrome → Install app from the browser menu.

An HTTPS host is required for installability. This ZIP is the app source package; it is not an APK. APK packaging and production cloud service setup require additional build/deployment steps and credentials.


## Firebase cloud sync setup (owner must configure)
This build includes a Firebase Authentication + Firestore sync module, but it cannot connect until the shop owner creates/configures a Firebase project. The app is designed to use Firebase Spark free tier; do not link a billing account. Quotas and availability are subject to Firebase terms and limits.

1. Open the Firebase Console and create a project.
2. Add a Web app to the project; copy its `apiKey`, `authDomain`, `projectId`, and `appId`. These are client configuration values, not passwords.
3. In Authentication → Sign-in method, enable Email/Password.
4. Create a Firestore database (production mode).
5. Set Firestore rules to the user-owned path used by this app:

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /users/{userId}/records/{recordGroup}/items/{recordId} {
      allow read, write: if request.auth != null && request.auth.uid == userId;
    }
  }
}
```

6. Host the app on HTTPS (for example, a static host with a free plan). Open Shop Settings → Cloud sync, paste the four web config values, enter the owner email/password, and use “Create owner account” once. On other devices, use “Sign in” with that same account. Use “Sync now” to manually merge/upload records; local records remain available offline.

**Caveats:** The owner sign-in gate and Firebase auth module restrict sign-in to the configured owner email (client-side check; Firestore UID rules remain the actual data security boundary). Metadata is stored beneath the same UID-owned items path. This sync module uses record-ID based merge/upsert. It currently does not propagate deletions or implement sophisticated concurrent edit conflict resolution; avoid editing the same record simultaneously on two offline devices. Password reset, automated encrypted exports, and comprehensive security review are still outstanding. The Firebase client config is not secret; Firestore rules and Authentication are the access controls.
