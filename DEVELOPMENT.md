# QuantDrill development guide

[Back to the project overview](README.md)

## Run locally

Use Node.js 22.12 or later.

```sh
npm ci
npm run dev
```

```sh
npm test
npm run build
npm run preview
```

The production build caches the app after its first successful online visit. To try an offline reload, open the preview once while online and wait for its service worker to activate. The development server runs without a service worker.

## Practice

- **Optiver 80-in-1** defaults to 80 questions in eight minutes. Set the question count and duration independently. Choose typed or multiple-choice answers, then choose whether wrong answers deduct points. A skip earns zero points under either scoring setting.
- The Optiver practice mix targets 45% whole numbers, 35% fractions, and 20% decimals. Most whole-number products use two-digit factors, including a smaller share with two larger factors. Longer decimal dividends are reserved for occasional exact-division drills. These are practice weights informed by candidate reports. Optiver's current public guidance leaves the question distribution unspecified. [Optiver recruiting FAQ](https://www.optiver.com/join-us/careers-in-focus/getting-hired/optiver-europe-recruitment-faq/), [candidate account](https://www.elitetrader.com/et/threads/anyone-interview-with-optiver.74632/page-2)
- **Short-term probability** has seven- and ten-minute presets, four difficulty mixes and optional Adaptive targeting. Enter a fraction, decimal or percent. Grading accepts answers within 0.5% of the exact magnitude. Each submission shows the reduced exact answer and its explanation. Adaptive uses recent category ratings to emphasize weaker topics and mixes in general practice.
- Press **Enter** to submit or continue, **S** to skip and **Esc** to finish. In multiple choice, enter the option number, then press Enter. A timed question on screen when time expires is recorded as skipped. Questions beyond it are unserved.
- Accuracy uses answered questions. Average question times include skips. Score history shows completed sets by trainer and mode. Timed scoreboards use only probability sets that reach the time limit. Individual attempts are saved immediately, including during sessions that are left open or interrupted.
- Use **Statistics → Practice history** to permanently delete a set and its linked attempts. Earlier attempts saved before set linking still contribute to category accuracy and speed. Probability attempts saved before difficulty tracking do not contribute to the new ratings.

## Set up Supabase sync

1. Create a Supabase project and run [supabase/schema.sql](supabase/schema.sql), followed by [supabase/permanent-set-deletion.sql](supabase/permanent-set-deletion.sql), in its SQL Editor. For existing projects, run only the permanent set deletion upgrade.
2. Copy [.env.example](.env.example) to `.env.local`. Set `VITE_SUPABASE_URL` to the project URL and `VITE_SUPABASE_ANON_KEY` to the public publishable or legacy anon key. Keep service-role keys and OAuth client secrets in Supabase.
3. In **Authentication → URL Configuration**, set your production Site URL and allow the exact redirect URLs that you use, including the trailing slash. For local testing that is normally `http://localhost:5173/`. For GitHub project Pages it is normally `https://YOUR-USER.github.io/YOUR-REPO/`. [Supabase redirect URL guide](https://supabase.com/docs/guides/auth/redirect-urls)
4. In Supabase, open **Authentication → Sign In / Providers → GitHub** and copy the callback URL. In GitHub, open **Settings → Developer settings → OAuth Apps → New OAuth App**. Set the homepage to your QuantDrill site and the authorization callback to the Supabase callback URL. Generate a client secret and enter it, along with the client ID, in the Supabase GitHub provider settings. Enable the provider and save. [Supabase GitHub sign-in guide](https://supabase.com/docs/guides/auth/social-sign-in/auth-github)
5. Keep the Email provider enabled for magic links. Supabase's built-in mail service sends only to Supabase project team members, so use your Supabase account email for personal testing. To deliver links to other addresses, enable custom SMTP under **Authentication → Emails** and enter your mail provider's SMTP settings. [Supabase email delivery guide](https://supabase.com/docs/guides/auth/auth-smtp)

Attempts are journaled in `localStorage` as soon as you submit or skip. The next sign-in imports that browser’s guest history into the signed-in account. Supabase stores immutable attempt, set summary, set deletion markers and served-question records. Attempt and set IDs are UUIDs. A composite owner and record key makes retried uploads idempotent. Row-level security permits authenticated users to read and insert only their own records. The app uploads queued entries and pulls remote records in the background, including after reconnecting. A set deletion removes linked practice records while retaining a marker that blocks old devices from uploading them again. Devices that practice offline at the same time can see the same new question before their histories merge.

A set’s detailed mistake review is available at the end of the set. The journal keeps the compact data needed for statistics, sync and duplicate prevention.

## Publish to GitHub Pages

1. Create your GitHub repository and set its Pages source to **GitHub Actions** under **Settings → Pages**.
2. If you want cloud sync, add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` as Actions repository variables under **Settings → Secrets and variables → Actions → Variables**. Add the Pages URL to your Supabase Auth redirect allow list.
3. Push the project to `main`. [The Pages workflow](.github/workflows/pages.yml) tests and builds the app, then publishes `dist/`. It takes Vite’s base path from GitHub’s Pages configuration so project repositories, user sites and custom domains resolve the built assets. [Vite GitHub Pages deployment guide](https://vite.dev/guide/static-deploy#github-pages)

## Add another trainer

Implement the [Trainer interface](src/core/trainer.ts) in a new directory such as `src/trainers/probability-long`. Export it and add it to [the trainer registry](src/trainers/index.ts). Existing trainer modules can stay independent.

| Member | Contract |
| --- | --- |
| `id`, `name`, `description` | Use a stable ID for saved history and names for navigation. |
| `categories`, `modes` | Declare the stable category labels and mode IDs used in questions and statistics. |
| `settings(mode)` | Describe the numeric fields and select controls for the given mode. |
| `rules(mode, settings)` | Set the question count, time limit, wrong-answer penalty and per-question feedback. Omitting count or time removes that limit. |
| `generate(context)` | Return a prompt, exact `Rational` answer, explanation, categories and difficulty. The context includes a random source, settings, known structural hashes and an optional adaptive category. Return a structural hash to have the shared practice screen record it as served. |
| `check(question, input)` | Return `true` for correct, `false` for incorrect and `undefined` for invalid input. |

The probability trainer composes typed experiments, event trees and queries. Its renderer and exact enumerator consume the same specification. The structural hash includes mathematical parameters and canonicalizes commutative Boolean branches independently of wording. Generation rejects trivial answers, redundant combinations, rare conditioning events, oversized enumerations and reduced denominators over the configured cap. Generated difficulty is a heuristic based on event complexity and the size of the sample space.

The seeded tests exercise 10,000 distinct structural hashes across all eight experiment families and check composition diversity with numeric parameters omitted. A separate seeded sample compares 500 exact answers against independent Monte Carlo sampling. Development mode also runs a lightweight Monte Carlo check for served probability questions.
