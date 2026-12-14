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

5. Deploy. Each push to `main` can redeploy automatically if you turn that on.

Create the mailbox first under **Emails** in hPanel. In production the form
shows an error, asking people to call, if the SMTP settings are missing or wrong.
