const fs = require('fs');
const path = require('path');
const express = require('express');
const { rateLimit } = require('express-rate-limit');

const store = require('../lib/db');
const auth = require('../lib/admin-auth');
const { randomCode } = require('../lib/order-codes');

module.exports = function adminRoutes({ bakeById, isProd }) {
  const router = express.Router();

  // Keep admin pages out of search engines and browser caches.
  router.use((req, res, next) => {
    res.set('X-Robots-Tag', 'noindex, nofollow');
    res.set('Cache-Control', 'no-store');
    next();
  });

  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (req, res) =>
      res.status(429).render('admin/login', {
        title: 'Admin sign in',
        error: 'Too many attempts. Wait 15 minutes and try again.',
      }),
  });

  router.get('/', (req, res) => {
    if (!process.env.ADMIN_PASSWORD) {
      return res.status(503).render('admin/login', {
        title: 'Admin sign in',
        error: 'Admin is turned off. Set ADMIN_PASSWORD in the environment variables, then restart the site.',
      });
    }
    if (!auth.isSignedIn(req)) return res.render('admin/login', { title: 'Admin sign in', error: null });

    res.render('admin/dashboard', {
      title: 'Admin',
      codes: store.listCodes(),
      posts: store.listPosts({ page: 1, perPage: 100 }).posts,
      bakeById,
      created: req.query.created ? String(req.query.created).split(',').filter(store.codeExists) : [],
      notice: req.query.notice || null,
    });
  });

  router.post('/login', loginLimiter, (req, res) => {
    if (!auth.passwordMatches(req.body.password || '')) {
      return res.status(401).render('admin/login', { title: 'Admin sign in', error: 'That password is not right.' });
    }
    auth.signIn(res, isProd);
    res.redirect(303, '/admin');
  });

  router.post('/logout', (req, res) => {
    auth.signOut(res);
    res.redirect(303, '/admin');
  });

  // Everything below needs a signed-in admin.
  router.use((req, res, next) => (auth.isSignedIn(req) ? next() : res.redirect(303, '/admin')));

  router.post('/codes', (req, res) => {
    const count = Math.min(50, Math.max(1, Number.parseInt(req.body.count, 10) || 1));
    const note = String(req.body.note || '').trim().slice(0, 80);
    const codes = new Set();
    while (codes.size < count) {
      const code = randomCode();
      if (!store.codeExists(code)) codes.add(code);
    }
    store.createCodes([...codes], note);
    res.redirect(303, `/admin?created=${[...codes].join(',')}#codes`);
  });

  router.post('/codes/:code/delete', (req, res) => {
    const removed = store.deleteUnusedCode(req.params.code);
    res.redirect(303, `/admin?notice=${removed ? 'code-deleted' : 'code-in-use'}#codes`);
  });

  router.post('/posts/:id/delete', (req, res) => {
    const post = store.getPost(Number(req.params.id));
    if (post) {
      store.deletePost(post.id);
      fs.rmSync(path.join(store.UPLOAD_DIR, path.basename(post.photo)), { force: true });
    }
    res.redirect(303, '/admin?notice=post-deleted#posts');
  });

  return router;
};
