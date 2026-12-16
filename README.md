# Cottage Bakery

Website for Cottage Bakery, a small bakery with recipes from around the world.
Built with Node.js, Express and EJS. Order enquiries are emailed through SMTP.

## Run it on your computer

```bash
npm install
cp .env.example .env   # then fill in SMTP settings, or leave them empty
npm run dev
```

Open http://localhost:3000. If SMTP is empty, form messages are printed in the
terminal instead of being emailed.

## Edit the content

| What | Where |
|------|-------|
| Name, address, phone, email, opening hours | `data/site.json` |
| Bakes, prices (VND), descriptions, "Fresh this week" (`"featured": true`) | `data/bakes.json` |
| Photos for each bake | `data/images.json` (keyed by bake `id`) |
| Home page hero, café and coffee photos | `photos` in `data/site.json` |
| Our story page | `views/story.ejs` |
| Colours and fonts | top of `public/css/style.css` |

The address and phone number in `data/site.json` are placeholders. Replace them
before going live.

`data/images.json` looks like this:

```json
{
  "croissant": {
    "url": "https://images.unsplash.com/photo-...",
    "alt": "Golden croissants on a wooden board",
    "credit": "Photographer name",
    "creditUrl": "https://unsplash.com/@username"
  }
}
```

A bake without a photo shows a simple drawing until you add one.

## Community page

`/community` shows photos and reviews from customers. To post, a customer needs
an **order code** from their receipt, such as `CB-7KQ4-M2XZ`. Each code works
for one post, and posts appear straight away.

The bakery team manages it at `/admin`:

- **Create codes**: make up to 50 at a time and print or write them on receipts.
- **Delete posts**: removes the post and its photo. The code stays used.
- Unused codes can be deleted too.

Admin is turned off until `ADMIN_PASSWORD` is set. Set `SESSION_SECRET` as well,
or everyone is signed out whenever the site restarts.

Uploaded photos are resized to at most 1200 px and saved as WebP. This also
removes location and camera data from phone photos.

### Where the data lives

Posts are stored in a SQLite database and photos in an `uploads` folder, both
inside `DATA_DIR` (default `./storage`, which is not in git).

**On Hostinger this folder may be erased when the site is redeployed from
GitHub.** To keep posts safe:

- Set `DATA_DIR` to a folder outside the app folder, if your plan allows it.
- Download a backup of the folder regularly with hPanel's File Manager,
  especially before redeploying.

`better-sqlite3` and `sharp` include compiled code. `npm install` on Hostinger
downloads the right version for its servers; if the build fails, check the
deploy log for these two packages.

## Chat assistant

Every page (except `/admin`) has a round chatbot icon in the bottom-left
corner that opens a chat with an AI assistant. It answers questions about the
menu, prices, opening hours, ordering and the community page, using the facts
in `data/site.json` and `data/bakes.json`, so keep those files up to date.
It can't take orders or payments; it sends people to the Visit page instead.

The assistant runs on Google Gemini or on Claude, whichever key you set.
Without a key the button is hidden.

- **Gemini (used first):** set `GEMINI_API_KEY`. Create one at
  aistudio.google.com, under "Get API key". The default model is
  `gemini-3.8-flash`.
- **Claude:** set `ANTHROPIC_API_KEY` (Claude Console at platform.claude.com,
  under API keys; it starts with `sk-ant-api03-`). The default model is
  `claude-opus-5-5`. It's only used when `GEMINI_API_KEY` is not set.
- `CHAT_MODEL` picks a different model from the same provider.
- Each reply can cost a little money on that account. To keep costs
  predictable: each visitor can send 20 messages per 10 minutes, messages are
  limited to 1,000 characters, only the last 12 messages are sent, and replies
  are kept short. Set a spending limit with your provider too.
- Conversations are kept only in the visitor's browser tab and are not saved
  on the server. Messages are sent to Google or Anthropic to generate the reply.

## Morning Oven game

`/play` is a small game: a customer orders a bake from the menu, you add its ingredients in order and put it in the oven before the 90 seconds run out. Each bake earns its menu price; a wrong ingredient spills the bowl and costs 3 seconds.

- Recipes, ingredients, round length and the tip are in `data/game.json`. A recipe only shows up if its bake id is also in `data/bakes.json`.
- The game runs in the browser (`public/js/game.js`). The best score is kept in that browser only; nothing is sent to the server.

## Push to GitHub

Create an empty repository on GitHub (no README), then:

```bash
git remote add origin https://github.com/<your-username>/cottage-bakery.git
git push -u origin main
```

## Deploy on Hostinger (Node.js Web App)

1. In hPanel, open **Websites > Add website > Node.js Apps** (Business or Cloud plan).
2. Choose **Import Git repository**, connect GitHub and pick this repository.
3. Build settings:
   - Framework: **Express**
   - Node version: **20** or newer
   - Entry file: `server.js`
   - Start command: `npm start`
4. Add environment variables:

   | Name | Value |
   |------|-------|
   | `NODE_ENV` | `production` |
   | `SMTP_HOST` | `smtp.hostinger.com` |
   | `SMTP_PORT` | `465` |
   | `SMTP_USER` | your Hostinger mailbox, e.g. `hello@your-domain.com` |
   | `SMTP_PASS` | that mailbox's password |
   | `CONTACT_TO` | where enquiries should arrive |
   | `ADMIN_PASSWORD` | password for `/admin` |
   | `SESSION_SECRET` | a long random string |
   | `DATA_DIR` | optional, see "Where the data lives" |
   | `GEMINI_API_KEY` or `ANTHROPIC_API_KEY` | turns on the chat assistant |
   | `CHAT_MODEL` | optional, see "Chat assistant" |

5. Deploy. Each push to `main` can redeploy automatically if you turn that on.

Create the mailbox first under **Emails** in hPanel. In production the form
shows an error, asking people to call, if the SMTP settings are missing or wrong.

## Preview on Vercel

The site also runs on Vercel, which is handy for sharing a preview. Hostinger
stays the main home, because **Vercel can't keep community posts**: it only
lets the app write to a temporary folder that is wiped often. On Vercel the
community page shows a notice saying posts are deleted after a while.

1. Sign in at vercel.com with GitHub, choose **Add New → Project** and import
   this repository. Vercel detects Express on its own; keep the default settings.
2. Under **Environment Variables**, add the ones you need (see the table in
   the Hostinger section): `GEMINI_API_KEY` for the chat, the `SMTP_*`
   values for the contact form, and `ADMIN_PASSWORD` plus `SESSION_SECRET`
   for `/admin`. Leave `DATA_DIR` unset.
3. Deploy. Every push to `main` deploys again.
