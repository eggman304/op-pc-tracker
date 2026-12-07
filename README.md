# One Piece PC Tracker

A personal One Piece TCG collection tracker: binders, display cases and a leader masterset, with daily TCGplayer prices, buy signals, a whole-market chart, and a morning push notification to your phone.

- **Website** (`index.html`, `app.js`, `style.css`): static, hosted on GitHub Pages. Sign-in required.
- **Database**: [Supabase](https://supabase.com) (free tier). Schema in `supabase/schema.sql`.
- **Daily job** (`scripts/daily.mjs`, `.github/workflows/daily.yml`): runs every morning on GitHub Actions. It refreshes the card catalog from [TCGCSV](https://tcgcsv.com) (a daily mirror of TCGplayer prices), saves prices, updates the market index, adds new mainline sets to the masterset, and sends the report to [ntfy](https://ntfy.sh).
- **Backfill** (`scripts/backfill.mjs`, `.github/workflows/backfill.yml`): run once by hand. It loads price history from TCGCSV's daily archives (back to Feb 2024) so the charts start full.

Daily price snapshots for every One Piece single are kept in `data/snapshots/` (about 50 KB a day).

## Setup

1. **Supabase → SQL Editor → New query**: paste all of `supabase/schema.sql` and click **Run**.
2. **Supabase → Authentication → Users → Add user → Create new user**: your email and a password, with *Auto Confirm User* ticked. Then go to **Authentication → Sign In / Providers** and turn **off** *Allow new users to sign up*.
3. **config.js**: fill in `supabaseUrl` and `supabaseAnonKey` from **Project Settings → API**. The anon key is meant to be public.
4. **GitHub → Settings → Secrets and variables → Actions → New repository secret**, three times:
   - `SUPABASE_URL`: the project URL
   - `SUPABASE_SERVICE_KEY`: the **service_role** key (secret, never put it in code or share it)
   - `NTFY_TOPIC`: your private ntfy topic name
5. **GitHub → Settings → Pages**: Source *Deploy from a branch*, branch `main`, folder `/ (root)`.
6. **GitHub → Actions**: run **Daily price check** once by hand, then **Backfill price history**.

## Notes

- The schedule is `41 11 * * *` UTC: 6:41 AM Eastern in winter, 7:41 AM in summer. GitHub can start scheduled runs a few minutes late.
- The market line is chained day to day over cards that existed on both days, so a new set doesn't count as market growth.
- GitHub pauses scheduled workflows in repos with no activity for 60 days. The daily job commits a snapshot every day, which keeps the repo active.
