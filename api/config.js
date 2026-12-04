// DevFit — GET /api/config
// Public read of the payment price and DuitNow QR only. The server uses the
// service-role key to read the single devfit_config row; writes go through the
// password-gated /api/admin (action: setConfig). Returns {} on any problem so the
// pricing page silently falls back to its built-in defaults.

import { haveServerConfig, sbSelect } from './_lib.js';

export default async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60');
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.status(405).json({ error: 'method' });
    return;
  }
  if (!haveServerConfig()) { res.status(200).json({}); return; }
  try {
    const rows = await sbSelect('devfit_config', 'id=eq.1&select=price,qr');
    const c = (Array.isArray(rows) && rows[0]) ? rows[0] : {};
    res.status(200).json({
      price: c.price || '',
      // A configured personal QR can still identify its holder, even if the picture is cropped.
      qr: process.env.DEVFIT_PUBLIC_BUSINESS_QR==='true'&&/^data:image\/(png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(c.qr||'')?c.qr:''
    });
  } catch (e) {
    res.status(200).json({});
  }
}
