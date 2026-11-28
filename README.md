# hayden.cool
One Cloudflare Worker serving a few small sections, all backed by one D1 database.

| Path | Section | Code |
| --- | --- | --- |
| `/` | list of sections | `src/home/` |
| `/blog` | microblog, RSS at `/blog/feed.xml`, admin at `/blog/admin` | `src/blog/` |
| `/ow` | overwatch practice tracker | `src/ow/` |
| `/login`, `/logout` | one session for the whole site | `src/shared/auth.js` |

`worker.js` only routes. Shared HTML helpers live in `src/shared/`, and every page uses `public/style.css`.

Each section prefixes its tables (`blog_notes`, `ow_…`): D1 is SQLite, which has no schemas.

1. How to run locally
Create `.dev.vars` (gitignored) with a local password:
`ADMIN_PASSWORD=something`

Create the local database:
`npx wrangler d1 migrations apply notes-db --local`

Run:
`npx wrangler dev`

2. Database changes
Every schema change is a new numbered file in `migrations/`:
`npx wrangler d1 migrations create notes-db describe_the_change`

Apply locally first, then remotely:
`npx wrangler d1 migrations apply notes-db --local`
`npx wrangler d1 migrations apply notes-db --remote`

Wrangler records applied migrations in the `d1_migrations` table, so each file runs once.
If a remote migration goes wrong, D1 Time Travel can restore the database to a point in time:
`npx wrangler d1 time-travel restore notes-db --timestamp=<unix seconds>`

3. Full first-time deployment to Cloudflare
Install Wrangler and log in:
`npm i -D wrangler`
`wrangler login`

Create the D1 database:
`wrangler d1 create notes-db`

Paste the returned database_id into wrangler.toml.
Create the tables remotely:
`wrangler d1 migrations apply notes-db --remote`

Set the admin password:
`wrangler secret put ADMIN_PASSWORD`

Deploy:
`wrangler deploy`

Verify at the *.workers.dev URL first.
In the Cloudflare dashboard, go to:
Workers & Pages → worker → Settings → Domains & Routes → Add → Custom domain → firstname.cool
Cloudflare will automatically create the DNS record and TLS configuration.

4. How to change my password
Run:
`wrangler secret put ADMIN_PASSWORD`

Enter the new password when prompted. Existing sessions become invalid because the session key is derived from ADMIN_PASSWORD.

5. Ideas I deliberately did not implement
None.
