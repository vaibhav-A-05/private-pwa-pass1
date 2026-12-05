# For You

A private mobile-first PWA with two passcode gates, a shared memory space and Love FM. Built with Next.js App Router, TypeScript, Tailwind and Supabase for a personal Vercel Hobby deployment.

## Deployment handoff

This is the setup recorded on December 5, 2026.

| Service | Status |
| --- | --- |
| GitHub | The application source is on `main` in [vaibhav-A-05/private-pwa-pass1](https://github.com/vaibhav-A-05/private-pwa-pass1). The repository is private, and the Vercel GitHub app was granted access to this repository only. |
| Supabase | The [private-pwa-pass1 project](https://supabase.com/dashboard/project/dgdxgqgkfwacgxhkvxij) exists in the **Private PWA** Free organization. The schema completed successfully, and the `private-media` bucket was verified in Storage. |
| Vercel | The [private-pwa-pass1 project](https://vercel.com/avani-c099/private-pwa-pass1) exists under **Avani** on Hobby. Its assigned production address is [private-pwa-pass1.vercel.app](https://private-pwa-pass1.vercel.app). Production environment variables and the first live deployment are pending. |

### Finish this deployment

1. In the [Supabase API Keys page](https://supabase.com/dashboard/project/dgdxgqgkfwacgxhkvxij/settings/api-keys/legacy), find the server-side `service_role` key for this project.
2. Open [Vercel → Environment Variables](https://vercel.com/avani-c099/private-pwa-pass1/settings/environment-variables). Select **Production** for these entries. Use the **Secret** type for the service-role key, session secret, and two initial passcodes. Keep those values in Vercel and your private credential storage.
3. Add the five required variables listed below. Use `https://dgdxgqgkfwacgxhkvxij.supabase.co` for `SUPABASE_URL`. Leave `APP_ORIGIN` unset to use the assigned Vercel address.
4. Check that Vercel uses the **Next.js** preset, the repository root `./`, and **Node.js 24.x**. Start a production deployment from `main` and wait for **Ready**.
5. Open the [home sign-in](https://private-pwa-pass1.vercel.app/) and [admin sign-in](https://private-pwa-pass1.vercel.app/admin). Sign in to each with its own passcode. In a home-only session, verify that the admin gate still asks for its own passcode. Complete the mobile QA checklist before sharing the home link.

The source previously passed a clean Node.js 24 build. Local PostgreSQL checks covered database access controls, ping behavior, and the media cleanup records. A 320 px Chrome test used a Supabase fixture to exercise both gates, photo upload, audio playback, and the offline screen. Live-device checks are pending.

## Personalize the project

The brief supplied no personal values. The included defaults are **For You**, **Maya**, **Love**, **Vaibhav** and **2024-02-14**. Edit the display names in `src/lib/model.ts`. Change the nickname, date and welcome text from **Admin → Settings**. To seed those values before deploying for the first time, edit the defaults in `supabase/schema.sql` before running it. The relationship start date is interpreted as midnight in the viewer’s local time zone.

## Directory map

| Path | Purpose |
| --- | --- |
| `src/app/` | PWA metadata, page shells, styles, and role-scoped HTTP API |
| `src/client/` | Gate, home tabs, player, photo compression, signed uploads and dashboard |
| `src/server/` | Server-only credentials, sessions, Supabase access, payload validation and storage lifecycle |
| `src/lib/` | Shared types, project values, tab configuration and calendar calculations |
| `public/` | Placeholder PNG icons, offline screen and service worker |
| `supabase/schema.sql` | Tables, seed settings, grants, RLS, storage bucket and transactional SQL functions |
| `.env.example` | Environment variable template |

## Set up a new Supabase Free project

1. In the [Supabase dashboard](https://supabase.com/dashboard), create a project in a Free organization. Choose a region near the people using the app.
2. Open **SQL Editor → New query**, paste the entire contents of `supabase/schema.sql`, and run it. Use a dedicated project for this app.
3. Under **Storage**, confirm `private-media` exists and is private. Keep it free of anonymous or authenticated Storage policies. In Storage settings, keep the project upload size limit at or above 15 MiB. The bucket enforces its own 15 MiB limit and the accepted MIME types.
4. From **Connect** or **Settings → API**, copy the Project URL. Under **Settings → API Keys → Legacy API keys**, reveal and copy the `service_role` key. Keep it server-side. The browser uploads to single-object signed URLs and needs no Supabase API key.
5. Open **Table Editor → settings** and confirm it contains one row. Check that RLS is enabled on the application tables. Public database roles have no policies or direct grants on these tables.

## Environment variables

The two initial passcodes serve different gates. Generate distinct values and keep a private copy before saving them in Vercel.

| Variable | Value |
| --- | --- |
| `APP_ORIGIN` | Local `http://localhost:3000` or the exact canonical HTTPS production origin, with no path. A Vercel deployment uses its production project URL when this is unset. |
| `SUPABASE_URL` | Supabase Project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase server-side `service_role` key |
| `SESSION_SECRET` | At least 32 bytes of random secret material. Generate it with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. |
| `INITIAL_HER_PASSCODE` | A unique high-entropy passcode, 8–128 characters |
| `INITIAL_ADMIN_PASSCODE` | A distinct high-entropy admin passcode, 8–128 characters |

## Run locally

Install Node.js 24. Copy `.env.example` to `.env.local` and fill in the values above. Run these commands from the directory containing `package.json`.

```sh
npm install
npm run dev
```

Visit [the local home gate](http://localhost:3000) and [the local admin gate](http://localhost:3000/admin). Start in Admin and create notes, polaroids and stations. To test the production PWA and offline screen locally, stop development and run `npm run build` followed by `npm start`.

Both initial passcodes work until their respective passcodes are first saved in Settings. After rotation the database hash takes precedence and existing sessions for that gate expire. Rotating the admin passcode also renews the current admin session. Use separate strong passcodes and share only the home passcode. The admin session lasts 12 hours and the home session lasts 30 days. Signing out removes the cookie for the current gate. Signed media URLs are temporary bearer links valid for up to 30 minutes.

## Deploy a new copy to Vercel Hobby

1. Extract the ZIP. Push its project files to a **private repository under your personal Git account**. Preserve `.gitignore`, `.env.example` and `package-lock.json`. Keep `.env.local` out of Git.
2. In [Vercel](https://vercel.com/new), use your personal Hobby account, import the repository and select the **Next.js** framework preset. Choose the directory containing `package.json` as the root. Select Node.js **24.x** in the project settings.
3. Add all server variables in the table above to the **Production** environment. You can initially leave `APP_ORIGIN` unset to use the Vercel production URL. If you later add a custom domain, set `APP_ORIGIN` to that canonical HTTPS origin and redeploy. Open the app at that configured origin when signing in or saving changes.
4. Deploy. Visit the canonical production URL, then `/admin`, and sign in separately. Use your phone’s browser menu to install on Android Chrome, or Safari’s **Share → Add to Home Screen** on iOS. The installable app uses an online session. The service worker caches only a generic offline screen.
5. Keep Vercel’s plan on Hobby and the Supabase organization on Free. Free projects can pause after low activity, and media uses Storage and egress quotas. Vercel Hobby is intended for personal, non-commercial projects. See [Vercel Hobby](https://vercel.com/docs/plans/hobby), [Supabase pricing](https://supabase.com/pricing), and [Supabase project pausing](https://supabase.com/docs/guides/platform/free-project-pausing).

Photo and audio bytes travel directly between the device and Supabase. Vercel handles small JSON requests, including upload authorization and media metadata validation. Deleted/replaced objects are removed through the Storage API. The database retains cleanup jobs and retries failures or abandoned uploads on later admin dashboard refreshes or media mutations. Photos are encoded by the browser as WebP or JPEG at up to 1400 px on the longer side. Browser support for decoding camera originals and for playing unusual audio codecs can vary. Standard MP3, AAC in M4A and PCM WAV are suitable fixtures.

## Mobile QA functional checklist

Run against a configured deployment on iOS Safari and Android Chrome. Repeat the install, login and audio checks from the home-screen app.

- **Gates and isolation.** In a fresh browser, check that `/` and `/admin` both request their own passcode. Try incorrect and correct codes. In a home-only session, visit `/admin` and request `/api/admin/dashboard` and `/api/admin/audio?id=…`. Confirm both APIs return 401 and the page still requires the admin passcode. Verify the two HttpOnly cookies in browser tools. Signing out of a gate clears that gate.
- **Ping and notes.** Send a ping with no active notes. It should record the chosen mood and confirm that no note is available. Add three active notes and one inactive note, send several pings and confirm there are no adjacent repeats while at least two notes are active. Toggle and edit a note, then retest. Refresh Admin’s ping feed and verify newest-first timestamps and mood tags. On a flaky network, retry an interrupted tap and confirm it produces one event.
- **Polaroids.** Upload two large photos. In the network panel, confirm the uploads go directly to Supabase. Check the stored images are WebP/JPEG and no edge exceeds 1400 px. On the home screen, tap a photo twice to inspect both sides. Move one card up, edit its wording, refresh the home screen and confirm the order and wording. Delete a card and verify its database row and object are removed.
- **Love FM.** Add MP3, AAC/M4A and PCM/WAV stations, including one audio file over 4.5 MB and under 15 MB. Try an oversized file and a renamed non-audio file. Test admin preview, then play a track on each phone. Seek midway, pause and resume, and inspect duration and buffering. Switch stations during playback. Confirm the old audio stops immediately, the new track starts at zero after tapping Play, and only one stream plays. Test **Reload track** after cutting and restoring connectivity. Replace then delete a track and verify cleanup.
- **Settings and sessions.** Change the nickname and welcome text and set a month-end or leap-day start date. Refresh the home app, check the greeting and live counter, then rotate both passcodes. Verify old codes and old sessions are rejected, new codes work, and values persist on reload.
- **Responsive and offline.** Check at 320 px and 430 px wide, with a phone keyboard open and in standalone mode. Verify the bottom bar and content remain usable and that navigation, controls and form fields have visible focus. Install and open the app once online, then reload offline and confirm the generic offline screen appears.

## Improve the app after launch

1. Test the current production build on iOS Safari and Android Chrome. Record the device, browser, exact steps, and expected and observed behavior for any issue.
2. Prioritize access and data issues, then playback, photo uploads, and mobile layout. Keep the first pass focused on functionality so styling changes can follow separately.
3. Build fixes locally and test them on a branch. Repeat the affected checks after production deployment.
