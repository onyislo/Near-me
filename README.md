# Near Me Pharmacy

A blue-and-white React and Tailwind workspace for recording sales, tracking stock, and logging payments. Supabase stores the records; the app does not seed demo data or process payments.

## Setup

1. Create a Supabase project and run [`supabase/schema.sql`](supabase/schema.sql) once in its SQL Editor.
2. In **Authentication → Users**, create and confirm `admin@nearme.co.ke` and set its password there. If changing the login for an existing workspace, update its current user rather than creating a new one so its records stay attached. Disable public sign-ups if only invited staff should use the project.
3. Copy `.env.example` to `.env.local`. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` from the Supabase project's connection settings. Never use a personal access token, secret key, or service-role key in the frontend.
4. With Node.js 22 or newer, run `npm ci` and `npm run dev`. To open the dev site on your phone, run `npm run dev -- --host 0.0.0.0` on a trusted network and use the displayed network URL.
5. Open the staff sign-in page at `/#signin`. After signing in, add products under **Inventory** before recording your first sale. To sign out, open the profile menu at the top right.

## Deploy on Vercel

In your Vercel project's **Environment Variables**, add these two entries using values from the same Supabase project's **Connect** dialog:

| Name | Value |
| --- | --- |
| `VITE_SUPABASE_URL` | Project URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Publishable key starting with `sb_publishable_` (never a secret or service-role key) |

Select **Production** for your live site and **Preview** if you also want preview deployments configured. Save the variables, then redeploy. Vite reads them at build time, so changes do not reach an existing deployment. The build command is `npm run build` and the output directory is `dist/`.

## How records work

- Use the top-left menu on phone or desktop to switch between the overview, sales, inventory, and payments. On the overview, select a day in the weekly chart to see its sales and collections.
- **Medicine sales by day** shows the units sold and sales value on a Nairobi calendar date, alongside the stock remaining now. Search by name or SKU to see a medicine even on days it did not sell.
- Saving a sale deducts inventory and records the items, prices, and any initial payment in one database transaction.
- Record later payments from the sale detail or the **Payments** page. Cash, M-Pesa, card, and bank transfer are labels for money received outside the app.
- Amounts are in KSh and daily totals use Nairobi time. Stock changes are relative: enter a positive quantity to add stock and a negative one to remove it.
- Each Supabase account has its own records, protected by row-level security. This version does not share records across staff accounts or store patient or prescription records.
