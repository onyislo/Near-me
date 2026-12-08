# Near Me Pharmacy

A blue-and-white React and Tailwind workspace for recording pharmacy sales, tracking stock, and managing customer and supplier balances. Supabase stores the records; the app does not seed demo data or process payments.

## Setup

1. Copy the entire contents of [`supabase/setup.sql`](supabase/setup.sql) into the Supabase SQL Editor and run it. This one file installs the app schema on a new project or applies the missing migrations on an existing Near Me project. It keeps existing records and does not change sign-in credentials.
2. In **Authentication → Users**, use an existing email and password account or create and confirm one. For an existing workspace, keep using its current account so its records stay attached. Disable public sign-ups if only invited staff should use the project.
3. Copy `.env.example` to `.env.local`. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` from the Supabase project's connection settings. Never use a personal access token, secret key, or service-role key in the frontend.
4. With Node.js 22.12 or newer, run `npm ci` and `npm run dev`. To open the dev site on your phone, run `npm run dev -- --host 0.0.0.0` on a trusted network and use the displayed network URL.
5. Open the staff sign-in page at `/#signin` and enter the email and password for your staff account. After signing in, choose **Stock → Add medicine** before recording your first sale. To sign out, open the profile menu at the top right.

After editing a SQL migration, refresh the all-in-one file with `npm run db:setup`.

## Deploy on Vercel

In your Vercel project's **Environment Variables**, add these two entries using values from the same Supabase project's **Connect** dialog:

| Name | Value |
| --- | --- |
| `VITE_SUPABASE_URL` | Project URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Publishable key starting with `sb_publishable_` (never a secret or service-role key) |

Select **Production** for your live site and **Preview** if you also want preview deployments configured. Save the variables, then redeploy. Vite reads them at build time, so changes do not reach an existing deployment. The build command is `npm run build` and the output directory is `dist/`.

## Install the app

Open the deployed HTTPS site and choose **Get the app** on the sign-in screen or in the workspace footer. When your browser offers **Install on this device**, use that button or install from its menu:

- **Android:** In Chrome, choose **Menu → Install app** or **Add to Home screen**. A downloadable APK is also available once you publish a release.
- **iPhone or iPad:** In Safari, choose **Share → Add to Home Screen**. If Safari offers **Open as Web App**, leave it on. No App Store download is needed.
- **Windows:** In Edge, choose **… → Apps → Install this site as an app**. No `.exe` is needed for that option. Run the optional `.exe` from a published release if you prefer a standalone Windows install with the app files bundled in it.

All versions use your existing staff account and live Supabase records. You may need to sign in again in the installed app.

## App updates

- **Installed from the website:** When a new deployment is ready, the app shows **App update ready**. Save your work, close all Near Me windows and tabs, and reopen the app. No reinstall is needed.
- **Installed from an `.exe` or `.apk`:** The app checks for a newer public release when opened or reconnected and hourly while open. **View update** opens the release in your browser; it does not download or run the installer automatically. Sync pending edits first, then install over the current app without uninstalling it.

## Work offline

1. Open the deployed HTTPS site or installed app, sign in online, and wait for the records to load.
2. On a trusted device, open your account menu and turn on **Keep an offline copy**. This stores pharmacy records, including customer and supplier details, on the device. For the web app, open the deployed HTTPS site online first so it can download the app files.
3. View and edit stock, record sales and payments, and manage customers and suppliers when offline. Edits appear immediately and are marked as pending until they sync automatically on reconnect. Keep the app open while it syncs. Do not clear site/app data while there are pending changes.

First sign-in requires a connection. If stock, prices, or balances changed elsewhere, a rejected edit stays on the device for review rather than overwriting live records. Resolve the rejection or remove it and enter a corrected edit; later changes wait in order. Sync pending edits before switching off offline editing or signing out. The offline copy does not store your password.

## Build downloadable installers

1. In GitHub, open **Settings → Secrets and variables → Actions → Variables**. Set `VITE_SUPABASE_URL` (HTTPS) and `VITE_SUPABASE_PUBLISHABLE_KEY` (starts with `sb_publishable_`) to the same values as your web deployment.
2. Run **Actions → App installers → Run workflow**. Download `windows-installer` (an `.exe` for Windows x64) and `android-apk` (a debug-signed test `.apk`) from the completed run’s **Artifacts**. Unzip each artifact before installing. The test APK is for testing only; uninstall it before installing the release APK because they use different signatures.
3. To publish stable downloads, create an Android release keystore once, for example with `keytool -genkeypair -v -keystore near-me-release.jks -alias near-me -keyalg RSA -keysize 2048 -validity 10000`. Keep the keystore and passwords private and reuse them for updates. Add these GitHub Actions **Secrets**:
   - `ANDROID_KEYSTORE_BASE64`: Base64-encoded keystore file (for example, `base64 -w 0 near-me-release.jks` on Linux).
   - `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`: The keystore password, alias, and key password. Use the keystore password for both password secrets if the keystore uses the same password for the key.
   - `WINDOWS_CERTIFICATE_BASE64` and `WINDOWS_CERTIFICATE_PASSWORD` are optional. Without a code-signing certificate, Windows may warn that the installer is from an unknown publisher.
4. Push a stable version tag matching `package.json` (for example, `v0.1.0`). The workflow publishes the signed `.apk` and Windows `.exe` together in **GitHub Releases** and configures them to check that repository for updates. Increase the app version for subsequent releases. Set `VITE_APP_DOWNLOADS_URL` in Vercel to your HTTPS releases page (for example, `https://github.com/onyislo/Near-me/releases/latest`) and redeploy so **Get the app** links to the downloads. Private releases do not trigger the toast; users with repository access can download them from GitHub manually.

To build the Windows installer locally on Windows, configure `.env.local`, run `npm ci`, then run `npm run build:windows`. The `.exe` is written to `installers/`. For a local Android test build with Android Studio and JDK 21, run `npm run build:native`, then `npx cap add android` on the first build or `npx cap sync android` after updating the app. Open the generated `android/` project and assemble the debug APK.

## How records work

- **Stock**: When adding a medicine with stock or adding more units, enter the total you paid for that batch, separately from the selling price per unit. Restocks update the average buying cost of the units on hand. If the existing units have no cost recorded, the new unit cost is also used to estimate theirs; use **Edit medicine** first if you know their cost. Choose **Remove units** to correct a stock count.
- **Sales**: Choose **Record sale**, select medicines and quantities, and choose **Paid in full**, **Paid some**, or **Will pay later**. If money is still owed, select or add the customer. The sale saves the cost of each medicine so later restocks or payments don’t change its gross profit or loss. This is sales value minus medicine cost, before other expenses. A sale without a recorded buying cost doesn’t show a margin.
- **Invoices**: Open any recorded sale as an invoice, or choose **Create invoice** to record a new sale. Both views use the same record, so stock is only deducted once. Search by invoice, sale number, or customer, then use **Print / Save PDF** in your browser. Sync pending sales and payments first. The invoice shows amounts charged, paid, and due, not internal buying costs.
- **Customers**: When adding a customer, choose **No debt** or enter the amount they already owe. You can also list the medicines and quantities they already took. This history doesn’t deduct stock or count as a new sale. Open their opening balance or sale from **Customers** or **Payments** to record a later payment. For an older unpaid sale without a name, open it and choose **Link customer**.
- **Suppliers**: Add a supplier with or without their first delivery. List what was supplied, the quantities, and the cost of each line, or enter the bill total without itemizing. Choose **Not paid yet**, **Paid part**, or **Paid in full**. Open the bill to see its items and balance or record later payments. Add units separately in **Stock** if they are not counted yet.
- **Overview** shows sales, customer payments received, stock alerts, and total customer debt. Debt appears as a negative amount and moves toward zero when customers pay. Select a day in **Weekly activity** to see gross profit or loss for sales with recorded buying costs. **Medicine sales by day** shows units sold by Nairobi date and how many units are in stock now.
- Amounts are in KSh and daily totals use Nairobi time. Payment methods are labels for money paid outside the app; supplier payments are kept separate from customer money received.
- **Delete records**: While online with no pending edits, open a record’s details or **Edit medicine** and confirm the deletion. Deleting a sale returns units to medicines that are still listed and removes its logged payments, without refunding money. Remove linked sales, opening records, or bills before deleting a customer or supplier.
- Each Supabase account has its own records, protected by row-level security. This version does not share records across staff accounts or store patient or prescription records.
