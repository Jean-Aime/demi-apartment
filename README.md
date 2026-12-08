# DEMI APARTMENT

Website for DEMI APARTMENT, eight private bedrooms across three shared apartment groups in Kimironko, Kigali, Rwanda.

## Stack

- React 18, TypeScript, Vite
- Tailwind CSS with the DEMI gold palette
- React Router for pages
- React Hook Form and Zod for the booking form
- Supabase (PostgreSQL) for booking requests

## Setup

1. Install dependencies: `npm install`
2. Copy `.env.example` to `.env.local` and fill in `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` from your Supabase project settings (Project Settings, API). The legacy `VITE_SUPABASE_ANON_KEY` is also supported. Never put a service-role key or database connection string in client-side environment variables.
3. Start the local site: `npm run dev`

## Supabase database

The schema lives in migrations applied to your Supabase project. The current migrations are:

1. `create_booking_requests`: the `booking_requests` table, row level security, and the original pending-request policy.
2. `prevent_overlapping_confirmed_bookings`: an exclusion constraint that stops two confirmed or checked-in stays from overlapping at the same residence, and the `get_booked_dates` function, which returns booked date ranges only (no guest details).
3. `admin_booking_access`: allows authenticated staff with the `admin` Supabase Auth app metadata role to read booking requests and update their status.
4. `property_management`: creates managed residence and property contact tables, seeds the current nine residences, and enables admin-only editing with public reads for published listings.
5. `paid_booking_checkout`: adds temporary payment holds, USD/EUR rate validation, verified payment metadata, and the database functions that atomically reserve dates and confirm verified payments.
6. `set_initial_room_rates`: applies USD 35/night to the nine seeded residences, as requested.
7. `allow_manual_reservation_confirmation`: keeps staff status management available while payment processing is not configured.
8. `full_reservation_journey`: adds server-priced 15-minute holds, guest details, a private checkout capability, reference-based admin search, rate limiting, expiry and status audit logging.
9. `configurable_room_content_and_availability`: names and publishes A1–C3 with photo-based editable descriptions, defaults all rooms to booking-disabled, adds verified room/shared amenities, editable house rules, uploaded property media, and admin-managed date blocks.
10. `room_specification_verification`: adds structured bed details and explicit bed/capacity verification; applies the supplied 2-guest, one-bedroom, one-bathroom, $35 USD, 15:00 check-in and 11:00 check-out values to A1–C3 while keeping all rooms booking-disabled.
11. `verify_capacity_for_all_rooms`: marks the user-confirmed two-guest capacity verified on A1–C3 while keeping online reservations disabled until each room's bed details are entered and verified.
12. `public_reservation_requests_for_unbookable_rooms`: lets guests send a clearly labeled, unconfirmed request for a selected published room while its instant-booking setup is incomplete. Requests do not hold dates or take payment.
13. `secure_checkout_for_existing_holds`: gives the server a payment reference for an existing private checkout hold; it does not create a second booking.
14. `apartment_groups_and_shared_facilities`: creates Apartment A, B and C, assigns the eight current bedrooms, and stores each apartment's shared living room and kitchen.
15. `allow_additional_image_formats`: removes the Storage bucket's JPG/PNG/WebP-only restriction so the app can upload other browser-recognized image formats.
16. `booking_request_status_lookup`: lets a guest retrieve only their request's room, dates, guest count and status by matching the reference and booking email.
17. `manage_public_gallery_photos`: adds the admin-managed public gallery and seeds its initial property photographs.
18. `admin_payment_details_and_booking_proofs`: adds admin-managed bank/MoMo details, payment preference fields, and a private receipt bucket with admin-only viewing.
19. `payment_request_instructions`: lets staff set an amount, guest-facing note, and proof-submission route; adds private proof upload for awaiting-payment requests and the 24-hour payment hold.

Apply them with the Supabase CLI (`supabase db push`) or by running each SQL file in the Supabase SQL editor, in order. All migrations are idempotent. For an existing project, apply any migrations that have not yet been applied; the two newest payment migrations are `20261208170000_admin_payment_details_and_booking_proofs.sql` followed by `20261208173000_payment_request_instructions.sql`.

Public visitors can read booked date ranges and create a reservation only through validated database functions. They cannot read booking rows, change a booking, or mark a payment as paid. Direct-payment receipts are stored in a private bucket; guests receive a one-time upload capability and only authenticated admins can create links to view a receipt. A random checkout token grants access only to that reservation's safe summary. Authorized admins can review guest details, search by booking reference, filter by status and check-in dates, and manage booking status.

Guests can use `/booking/track` to follow up with the request reference and booking email. The lookup is read-only and returns only the matching room, dates, guest count and status; it does not create a booking or take payment. Apply migration 16 before enabling the tracker. Payment method, payment timing, amount and any attached private proof are stored with the booking request for staff review.

## Admin dashboard

The admin workspace is available at `/admin` (the `/admin/login` path also opens sign-in) with sections for overview, bookings, apartments, gallery photographs, room availability, amenities, house rules, calendar, guests, reports, and property settings. Apply all migrations, create a unique staff account in Supabase Dashboard → Authentication → Users, then set that user's **app metadata** to include `"role": "admin"`. Room profiles and gallery images, guest-visible amenity records, shared property facilities, verified house rules, and date blocks are managed in the dashboard and stored in Supabase. The Gallery section lets admins upload image files or add public image URLs, publish or save drafts, and delete entries. Only amenities/rules marked both verified and published are public. New rooms default to unpublished and booking-disabled; the current A1–C2 bedrooms are published but booking-disabled until required facts are verified. The database independently enforces booking readiness and date availability.

If the admin sign-in screen stays on “Checking secure access,” the app now reveals the sign-in form after a short session-check timeout and shows a configuration/network message instead of waiting indefinitely. Confirm the local `.env.local` or Vercel variables use `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`, and that the Supabase project is reachable.

The public location map and directions use the property pin at `-1.9239339, 30.1022414` in Kigali.

### Connect Supabase and Vercel

1. In Supabase, open the project used for this website and copy its **Project URL** and **Publishable key** from Project Settings → API (the legacy anon/public key also works).
2. For local development, put these in `.env.local`:
   ```dotenv
   VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
   VITE_SUPABASE_PUBLISHABLE_KEY=YOUR_SUPABASE_PUBLISHABLE_KEY
   ```
   Restart Vite after editing the file. `.env.local` is local-only; do not commit it.
3. In the Vercel project, open Settings → Environment Variables. Add the same two variables for **Production**, and for **Preview** if preview deployments should use Supabase. Save, then redeploy so the built frontend receives them.
4. Apply this repository's database migrations to that same Supabase project. With the Supabase CLI installed, run `supabase login`, `supabase link --project-ref YOUR_PROJECT_REF`, then `supabase db push` from the repository root. Alternatively, in Supabase SQL Editor, run any unapplied migration SQL files in filename order. Make sure the payment migrations listed above are applied.
5. In Supabase Authentication → URL Configuration, set the deployed Vercel domain as the Site URL and add the Vercel production and preview URLs to Redirect URLs. In Authentication → Users, create the staff account; set its **App Metadata** to include `"role": "admin"`, then sign out and back in.
6. Open `/admin/settings` and enter only verified, public-facing bank/MoMo details. Open `/admin/bookings` to set the amount, message, and proof route when moving a request to **Awaiting payment**.

Only the Project URL and publishable/anon key belong in `VITE_*` browser variables. Never put the Supabase service-role key, database password, or connection string in Vercel frontend variables, `.env.local`, or source control. Database migrations must be applied to the project matching the configured URL; a successful Vercel build alone does not migrate Supabase.

The `property-media` Supabase Storage bucket is public-read for website photographs and write-protected to admin accounts. Dashboard image upload accepts browser-recognized image formats plus HEIC/HEIF up to 5 MB; HEIC/HEIF uploads are converted to JPEG for web display. Pasting a publicly accessible image URL does not require Storage upload.

### Image upload troubleshooting

- Confirm `.env.local` contains the Supabase project's `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` (or the supported legacy `VITE_SUPABASE_ANON_KEY`), then restart Vite after changing the file.
- Apply all migrations to the same Supabase project named by those settings. The `property-media` bucket and its admin upload/public-read policies are created by `configurable_room_content_and_availability`; the final image-format migration must also be applied for additional image formats.
- Sign in with an account whose Supabase **app metadata** contains `"role": "admin"`. User metadata alone does not grant upload permission.
- Check the admin page's error message if an upload fails. The image preview appears only after the upload is accepted by Storage; a pasted URL must be publicly accessible to preview.
- Never put a Supabase service-role key in `.env.local` or any `VITE_` variable.

## Booking setup and channel management

Beds24 is the selected property-management and channel-management platform for the eight private bedrooms. Its published channel-manager information describes two-way connections with Airbnb and Booking.com, plus a direct booking engine. Set up and verify the property, room inventory, rates and restrictions in Beds24 before taking direct online bookings.

The website can embed the property's Beds24 booking engine by setting `VITE_BEDS24_BOOKING_URL` to the secure booking URL from the Beds24 account. The embed is restricted to HTTPS Beds24 domains and is shown only when every published room has booking enabled. Configure and verify the external inventory and channel synchronization before enabling direct bookings.

The website's Supabase calendar includes confirmed stays, unexpired holds and admin-created room-specific date blocks. `/admin/availability` lists confirmed stays and active holds separately from manual blocks; guests cannot book those occupied dates. It is not automatically synchronized with Beds24, Airbnb or Booking.com. Do not accept direct confirmed website reservations alongside OTA bookings until inventory is connected and kept in sync.

## Reservation journey

The public booking page guides guests through five steps for an instant reservation and six for an unbookable-room request:

1. Select check-in/check-out dates and the number of adults and children.
2. Search the database-backed website calendar and choose an available, booking-enabled residence. Booked stays, unexpired holds and admin date blocks are excluded; the database rechecks availability when the hold is created.
3. Provide first/last name, email, international phone, country, optional arrival time and special requests.
4. Review the room, dates, guests and database-configured nightly-rate estimate, then acknowledge the terms, privacy and cancellation information.
5. For a booking-enabled room, create a 15-minute database hold and continue to hosted payment. For a room not enabled for instant booking, guests review admin-entered bank, mobile-money and optional other payment details, select a method and choose to pay after confirmation or pay the full current estimate directly. Direct pay requires a receipt upload; the request remains pending and does not hold dates. A request reference is created before the guest transfers funds so it can be included with the transfer. Payment proof remains private and awaits admin verification. The checkout link for a hold is refresh-safe and uses a random capability token distinct from the guest-visible `DEMI-YYYY-XXXXXX` reference.
6. Review the submitted request reference and selected payment preference. The property must still verify availability and the final amount; neither a request nor an uploaded receipt confirms or holds a stay.

The database owns price calculation, occupancy/minimum-stay checks, collision prevention, the 15-minute expiry, policy-acceptance timestamp (`draft-v1`) and a per-email request limit. Flutterwave hosted checkout is integrated with the existing hold: the server creates the payment session, verifies the provider callback and webhook, and confirms only a verified payment. Card data is entered on Flutterwave and is never collected or stored by this site. Real payments remain unavailable until the migration is applied, the Edge Functions are deployed, and the Flutterwave test/live secrets and site URL are securely configured. Requests for rooms not enabled for online booking are not holds and cannot be paid; staff must verify and enable a room before guests can use the payment flow. Taxes and fees are not configured; the displayed estimate is nightly rate × nights.

The eight published bedrooms are named A1, A2, A3, B1, B2, B3, C1 and C2. They are grouped into three apartments and share the living room and kitchen within their own group. In `/admin/apartments`, enter verified bed details and explicitly verify both bed configuration and maximum occupancy before enabling instant online reservations. The database enforces these checks independently. Until then, guests can submit a request for a selected bedroom; pending inquiries do not hold dates. After reviewing availability, staff can move a request to `awaiting_payment`, which creates a 24-hour temporary hold and sends the guest the admin's amount, note and selected proof-submission route. If payment is not recorded by the deadline, the request expires and its dates are released. Once paid and confirmed, the stay remains blocked in `/admin/availability`. Add confirmed amenities in `/admin/amenities` and approved policies in `/admin/house-rules`; no sample amenities or house rules are seeded. Use `/admin/availability` to block dates for owner use or maintenance. Airbnb/Booking.com synchronization is not implemented by these database tables; it needs the external channel manager.

Statuses include `pending` (unconfirmed room requests), `awaiting_payment` (a 24-hour temporary hold for a payment request, or an instant-booking hold), `confirmed`, `cancelled`, `expired`, `checked_in` and `checked_out`. Payment state is separate. Admin status changes are audited; guests cannot mark a payment as received. Admins can view a private receipt and mark a manual transfer received only after checking the bank or mobile-money account, or confirming external proof sent by WhatsApp/email. Confirm a booking manually only after checking inventory and verifying payment.

### Manual bank and mobile-money payments

Apply `20261208170000_admin_payment_details_and_booking_proofs.sql` and then `20261208173000_payment_request_instructions.sql`. Configure verified business-account details in `/admin/settings`: bank, account holder and account number, optional branch/SWIFT code, mobile-money provider, registered name, number and merchant code, plus optional instructions for another method. These values are shown on public booking and tracking pages, so use only payment details approved for public sharing; no placeholder account numbers are seeded.

For request-only rooms, guests choose a method and timing at Step 5. If they choose direct payment, the site first creates a request reference, then the guest transfers the full current estimate and uploads a JPG, PNG, WebP, HEIC, HEIF or PDF receipt (up to 5 MB). The request remains unconfirmed and does not hold dates. Admins review the private receipt in the booking details and mark the payment received only after verifying the transfer independently.

For a guest who chooses to pay after confirmation, the admin can change the request to `awaiting_payment`, set the final amount and currency, add a guest-visible payment note, and select one proof route: private upload on the website, WhatsApp, or email. The request holds the dates for 24 hours. If the hold expires, its dates are released; a website receipt already submitted remains available to the admin for review. With website upload, the guest submits the receipt from `/booking/track`; with WhatsApp or email, the tracker shows the admin-entered contact and a ready-to-use link. The tracker also shows the payment amount, current account details, admin note, payment state, and deadline. Admins verify proof in the selected channel and record receipt in the booking details before confirming the stay.

### Payment deployment and configuration

The selected provider is Flutterwave. Before enabling real payments:

1. Apply `secure_checkout_for_existing_holds` after the other migrations.
2. Deploy `create-checkout`, `verify-payment` and `flutterwave-webhook` to the same Supabase project used by the app.
3. Configure `FLW_SECRET_KEY`, `FLW_SECRET_HASH` and `SITE_URL` in Supabase Edge Function secrets. Use Flutterwave test credentials first; never put secrets in frontend `VITE_*` variables or commit them.
4. Configure the Flutterwave webhook URL as `https://<project-ref>.supabase.co/functions/v1/flutterwave-webhook` and use the same webhook secret hash as `FLW_SECRET_HASH`.
5. Test successful, failed, cancelled and expired payments in Flutterwave test mode before using live credentials.

The checkout session is created for the existing 15-minute reservation hold using its private checkout token; it does not create a duplicate booking. Payment success is trusted only after server-side transaction verification. A paid transaction arriving after the hold expires or after its dates are reassigned is reported for staff resolution rather than silently confirming an overlapping stay. Never ask guests to submit card numbers or security codes through this website.

## Placeholder content

Content that must be replaced before launch is marked as placeholder:

- `src/data/site.ts`: contact email, telephone, address and social links (empty until confirmed). Verified reviews are empty by design.
- Supabase `/admin/apartments`: edit all room names, descriptions, photos, bed configurations, bedroom and bathroom counts, occupancy, sizes, check-in/check-out times, nightly rates, and minimum stays. Room records can be changed without source-code edits.
- Supabase `/admin/amenities` and `/admin/house-rules`: add verified room/shared facilities and approved house rules. Draft or unverified records are hidden from guests.
- `src/data/policies.ts`: policy wording. Bracketed values such as `[retention period]` must be completed by the property.
- `src/data/media.ts`: demonstration photography from Pexels. Replace each room's images with owner-approved photographs of that specific room.

## Not yet built

- Beds24 account configuration, property/room mapping, booking-engine URL, and channel activation. No live Airbnb or Booking.com connection or data import is implemented by this repository.

## Scripts

- `npm run dev`: local development server
- `npm run typecheck`: TypeScript checks
- `npm run lint`: linting
- `npm run build`: production build in `dist/`
