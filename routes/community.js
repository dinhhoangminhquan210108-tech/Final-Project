const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const multer = require('multer');
const sharp = require('sharp');
const { rateLimit } = require('express-rate-limit');

const store = require('../lib/db');
const { normaliseCode } = require('../lib/order-codes');

const MAX_UPLOAD_MB = 8;
const PER_PAGE = 24;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_MB * 1024 * 1024, files: 1, fields: 10 },
});

module.exports = function communityRoutes({ menu, bakeById }) {
  const router = express.Router();

  const render = (res, status, extra) => {
    const filter = extra.filter || null;
    const page = extra.page || 1;
    const { posts, total, pages } = store.listPosts({ bake: filter, page, perPage: PER_PAGE });
    res.status(status).render('community', {
      title: 'Community',
      menu,
      bakeById,
      posts,
      total,
      pages,
      page,
      filter,
      ratings: store.ratingSummary(),
      values: {},
      errors: {},
      status: null,
      maxUploadMb: MAX_UPLOAD_MB,
      ...extra,
    });
  };

  router.get('/', (req, res) => {
    const filter = bakeById[req.query.bake] ? req.query.bake : null;
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    render(res, 200, {
      filter,
      page,
      status: req.query.posted === '1' ? 'posted' : null,
      values: { bake: filter || '' },
    });
  });

  const postLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 6,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (req, res) => render(res, 429, { status: 'limited', values: req.body || {} }),
  });

  router.post('/', postLimiter, (req, res, next) => {
    upload.single('photo')(req, res, (err) => {
      if (!err) return next();
      if (err instanceof multer.MulterError) {
        const message =
          err.code === 'LIMIT_FILE_SIZE'
            ? `This photo is larger than ${MAX_UPLOAD_MB} MB. Choose a smaller photo.`
            : 'The photo could not be uploaded. Choose one JPG, PNG or WebP photo.';
        return render(res, 400, { values: req.body || {}, errors: { photo: message } });
      }
      next(err);
    });
  }, async (req, res, next) => {
    const values = {
      code: String(req.body.code || '').trim().slice(0, 20),
      name: String(req.body.name || '').trim().slice(0, 60),
      bake: String(req.body.bake || ''),
      rating: Number.parseInt(req.body.rating, 10),
      body: String(req.body.body || '').trim().slice(0, 1000),
    };
    const errors = {};
    const code = normaliseCode(values.code);

    if (!values.code) errors.code = 'Enter the order code from your receipt.';
    else if (!code) errors.code = 'Order codes look like CB-7KQ4-M2XZ. Check the code on your receipt.';
    else {
      const state = store.checkCode(code);
      if (state === 'unknown') errors.code = "We couldn't find that order code. Check it against your receipt.";
      if (state === 'used') errors.code = 'This order code has already been used for a post.';
    }
    if (!values.name) errors.name = 'Enter the name to show with your post.';
    if (!bakeById[values.bake]) errors.bake = 'Choose the bake you ordered.';
    if (!(values.rating >= 1 && values.rating <= 5)) errors.rating = 'Choose a rating from 1 to 5 stars.';
    if (values.body.length < 10) errors.body = 'Write a few words about your bake: at least 10 characters.';
    if (!req.file) errors.photo = 'Add a photo of your bake.';

    let photo;
    if (req.file && !errors.photo) {
      try {
        photo = await processPhoto(req.file.buffer);
      } catch {
        errors.photo = 'This file is not a photo we can open. Choose a JPG, PNG or WebP photo.';
      }
    }

    if (Object.keys(errors).length) {
      return render(res, 422, { values, errors });
    }

    const filename = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}.webp`;
    const filePath = path.join(store.UPLOAD_DIR, filename);
    try {
      fs.writeFileSync(filePath, photo);
      const result = store.createPost({
        bake_id: values.bake,
        name: values.name,
        rating: values.rating,
        body: values.body,
        photo: filename,
        code,
      });
      if (result.error) {
        fs.rmSync(filePath, { force: true });
        errors.code = result.error === 'used'
          ? 'This order code has already been used for a post.'
          : "We couldn't find that order code. Check it against your receipt.";
        return render(res, 422, { values, errors });
      }
      res.redirect(303, '/community?posted=1#posts');
    } catch (err) {
      fs.rmSync(filePath, { force: true });
      next(err);
    }
  });

  return router;
};

// Resizes the photo and re-encodes it, which also drops location and camera data.
async function processPhoto(buffer) {
  const image = sharp(buffer, { failOn: 'error' });
  const { format } = await image.metadata();
  if (!['jpeg', 'png', 'webp'].includes(format)) throw new Error('Unsupported image');
  return image
    .rotate()
    .resize({ width: 1200, height: 1200, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 80 })
    .toBuffer();
}
