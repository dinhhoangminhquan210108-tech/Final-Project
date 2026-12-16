require('dotenv').config();

const path = require('path');
const express = require('express');
const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');
const nodemailer = require('nodemailer');

const store = require('./lib/db');
const communityRoutes = require('./routes/community');
const adminRoutes = require('./routes/admin');
const chatRoutes = require('./routes/chat');
const assistant = require('./lib/assistant');

const site = require('./data/site.json');
const bakes = require('./data/bakes.json');
const images = loadImages();

const app = express();
const PORT = process.env.PORT || 3000;
const isProd = process.env.NODE_ENV === 'production';

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.set('trust proxy', 1);

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        imgSrc: ["'self'", 'data:', 'https://images.unsplash.com'],
        styleSrc: ["'self'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com'],
        scriptSrc: ["'self'"],
        frameSrc: ['https://www.google.com'],
        formAction: ["'self'"],
      },
    },
  })
);
app.use(express.urlencoded({ extended: false, limit: '20kb' }));
app.use(express.static(path.join(__dirname, 'public'), { maxAge: isProd ? '7d' : 0 }));
// Customer photos from the community page, kept outside the code folder.
// A plain route rather than express.static, which Vercel doesn't run.
app.get('/uploads/:file', (req, res, next) => {
  if (!/^[\w-]+\.webp$/.test(req.params.file)) return next();
  res.sendFile(req.params.file, { root: store.UPLOAD_DIR, maxAge: isProd ? '30d' : 0 }, (err) => {
    if (err) next();
  });
});

const regions = [
  { id: 'europe', label: 'Europe' },
  { id: 'middle-east', label: 'Middle East & North Africa' },
  { id: 'asia', label: 'Asia' },
  { id: 'americas', label: 'The Americas' },
];

const menu = bakes.map((bake) => ({ ...bake, image: images[bake.id] || null }));
const bakeById = Object.fromEntries(menu.map((bake) => [bake.id, bake]));

// Adds each bake's average community rating, if it has any reviews.
const withRatings = (list) => {
  const ratings = store.ratingSummary();
  return list.map((bake) => ({ ...bake, rating: ratings[bake.id] || null }));
};
const countryCount = new Set(bakes.map((b) => b.country)).size;

// The Morning Oven game: each order is a bake from the menu with a short recipe.
const game = require('./data/game.json');
// Built on first use, once app.locals.imageUrl exists.
let gameData;
const buildGameData = () => ({
  seconds: game.seconds,
  mistakePenalty: game.mistakePenalty,
  perfectTip: game.perfectTip,
  ingredients: game.ingredients,
  orders: Object.entries(game.recipes)
    .filter(([id]) => bakeById[id])
    .map(([id, steps]) => {
      const bake = bakeById[id];
      return {
        id,
        name: bake.name,
        country: bake.country,
        price: bake.price,
        steps,
        image: bake.image ? { url: app.locals.imageUrl(bake.image, 320), alt: bake.image.alt } : null,
      };
    }),
});

const vnd = new Intl.NumberFormat('vi-VN');
app.locals.site = site;
// Vercel can't keep community posts, so the site says so there.
app.locals.postsNotKept = Boolean(process.env.VERCEL);
// The chat button only appears when an Anthropic API key is set.
app.locals.chatEnabled = assistant.isEnabled();
app.locals.chatProvider = assistant.PROVIDER === 'gemini' ? 'Gemini' : 'Claude';
app.locals.formatPrice = (value) => `${vnd.format(value)} ₫`;
// SQLite stores times in UTC; show dates as they are in Vietnam.
const dateFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Ho_Chi_Minh',
});
app.locals.formatDate = (sqliteTime) => dateFormat.format(new Date(`${sqliteTime.replace(' ', 'T')}Z`));
// Local images (paths starting with "/") are served as they are;
// Unsplash images are resized by Unsplash's image CDN.
app.locals.isLocalImage = (image) => image.url.startsWith('/');
app.locals.imageUrl = (image, width) =>
  image.url.startsWith('/')
    ? image.url
    : `${image.url}${image.url.includes('?') ? '&' : '?'}auto=format&fit=crop&w=${width}&q=70`;

app.use((req, res, next) => {
  res.locals.currentPath = req.path;
  next();
});

app.get('/', (req, res) => {
  res.render('home', {
    title: 'Bakes from around the world',
    featured: withRatings(menu.filter((b) => b.featured)),
    bakeCount: menu.length,
    countryCount,
    regions: regions.map((r) => ({
      ...r,
      countries: [...new Set(menu.filter((b) => b.region === r.id).map((b) => b.country))],
    })),
  });
});

app.get('/menu', (req, res) => {
  const active = regions.some((r) => r.id === req.query.region) ? req.query.region : 'all';
  res.render('menu', { title: 'Menu', menu: withRatings(menu), regions, active });
});

app.get('/play', (req, res) => {
  gameData ||= buildGameData();
  res.render('play', { title: 'Morning Oven game', game: gameData });
});

app.get('/our-story', (req, res) => {
  res.render('story', { title: 'Our story', countryCount });
});

app.get('/visit', (req, res) => {
  res.render('visit', {
    title: 'Visit & order',
    values: { bake: req.query.bake || '' },
    errors: {},
    status: req.query.sent === '1' ? 'sent' : null,
    menu,
  });
});

const contactLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: (req, res) =>
    res.status(429).render('visit', {
      title: 'Visit & order',
      values: req.body,
      errors: {},
      status: 'limited',
      menu,
    }),
});

app.post('/visit', contactLimiter, async (req, res) => {
  // Hidden field that people never see; bots tend to fill it in.
  if (req.body.website) return res.redirect(303, '/visit?sent=1');

  const values = {
    name: clean(req.body.name, 80),
    email: clean(req.body.email, 120),
    phone: clean(req.body.phone, 30),
    bake: clean(req.body.bake, 80),
    date: clean(req.body.date, 20),
    message: clean(req.body.message, 2000),
  };
  const errors = validate(values);

  if (Object.keys(errors).length) {
    return res.status(422).render('visit', { title: 'Visit & order', values, errors, status: null, menu });
  }

  try {
    await sendEnquiry(values);
    res.redirect(303, '/visit?sent=1');
  } catch (err) {
    console.error('Could not send enquiry email:', err.message);
    res.status(502).render('visit', { title: 'Visit & order', values, errors: {}, status: 'failed', menu });
  }
});

app.use('/community', communityRoutes({ menu, bakeById }));
app.use('/admin', adminRoutes({ bakeById, isProd }));
app.use('/api/chat', chatRoutes({ site, menu }));

app.use((req, res) => {
  res.status(404).render('404', { title: 'Page not found' });
});

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).render('404', { title: 'Something went wrong', serverError: true });
});

// Vercel runs the exported app itself; everywhere else, start a server.
if (!process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`Cottage Bakery is running on http://localhost:${PORT}`);
  });
}

module.exports = app;

function loadImages() {
  try {
    return require('./data/images.json');
  } catch {
    return {};
  }
}

function clean(value, max) {
  return String(value || '').trim().slice(0, max);
}

function validate(v) {
  const errors = {};
  if (!v.name) errors.name = 'Enter your name so we know who to reply to.';
  if (!v.email) errors.email = 'Enter your email address so we can reply.';
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email))
    errors.email = 'Enter an email address like name@example.com.';
  if (v.date && !/^\d{4}-\d{2}-\d{2}$/.test(v.date)) errors.date = 'Choose a date from the calendar.';
  if (v.message.length < 10) errors.message = 'Tell us a little more: at least 10 characters.';
  return errors;
}

let transporter;
function getTransporter() {
  if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS) return null;
  if (!transporter) {
    const port = Number(process.env.SMTP_PORT || 465);
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    });
  }
  return transporter;
}

async function sendEnquiry(v) {
  const lines = [`Name: ${v.name}`, `Email: ${v.email}`];
  if (v.phone) lines.push(`Phone: ${v.phone}`);
  if (v.bake) lines.push(`Bake: ${v.bake}`);
  if (v.date) lines.push(`Wanted for: ${v.date}`);
  lines.push('', v.message);

  const mailer = getTransporter();
  if (!mailer) {
    if (isProd) throw new Error('SMTP settings are missing');
    console.log('[dev] SMTP is not configured. This enquiry would have been emailed:\n' + lines.join('\n'));
    return;
  }

  await mailer.sendMail({
    from: `"Cottage Bakery website" <${process.env.SMTP_USER}>`,
    to: process.env.CONTACT_TO || process.env.SMTP_USER,
    replyTo: `"${v.name.replace(/"/g, '')}" <${v.email}>`,
    subject: v.bake ? `Order enquiry: ${v.bake}` : `Message from ${v.name}`,
    text: lines.join('\n'),
  });
}
