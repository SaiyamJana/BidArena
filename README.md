# Auction House
## Run locally
`npm install`, copy `.env.example` to `.env` (leave CLIENT_ORIGIN unset locally), `npm start`, open http://localhost:3000. Organizer: `saiyam` / `1234` (change it in Settings).

Use a new database name in MONGODB_URI, separate from your old site.
## Deploy
1. Push to a new GitHub repository.
2. Render web service: build `npm install`, start `npm start`, set MONGODB_URI, JWT_SECRET, CLIENT_ORIGIN (frontend URL, no trailing slash). Run one instance only.
3. Netlify: set BACKEND_URL to the Render URL (`netlify.toml` does the rest). Vercel: build command `node build.js`, output directory `public`.
## Sounds
Put `auction.mp3`, `button.mp3`, `sold.mp3` in `public/audio/`. Without them, built-in synthesized sounds play.
## Decisions
- Login uses a signed token in localStorage, not a cookie, because mobile browsers often block cross-site cookies.
- Anyone can watch without logging in once an auction has started.
- Teams and captains are stored inside their auction document; the organizer is a separate collection.
- Captains belong to the latest auction. Creating a new one retires the previous logins.
- A bid restarts the timer. At zero the leader wins, or the player is unsold.
- Completing marks remaining players unsold. Preselected prices are not limited by the maximum bid.
- Announcements are limited to 300 characters. Each device uses its own installed voices.
