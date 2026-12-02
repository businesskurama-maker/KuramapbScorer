/* Photo helper shared by the booking pages: every upload becomes WebP ≤ 200 KB (JPEG only where the browser
 * cannot make WebP), stored in the member's own folder of the public 'dk-social' bucket. */
(function () {
  'use strict';
  const MAXB = 200 * 1024, BUCKET = 'dk-social';
  const toBlob = (cv, type, q) => new Promise((r) => cv.toBlob(r, type, q));
  async function shrink(file, max, square) {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('image')); i.src = url; });
      const W = img.naturalWidth, H = img.naturalHeight;
      let side = Math.min(max, square ? Math.min(W, H) : Math.max(W, H));
      for (let pass = 0; pass < 8; pass++) {
        const cv = document.createElement('canvas'), g = cv.getContext('2d');
        if (square) { cv.width = cv.height = side; const s = Math.min(W, H); g.imageSmoothingQuality = 'high'; g.drawImage(img, (W - s) / 2, (H - s) / 2, s, s, 0, 0, side, side); }
        else { const k = side / Math.max(W, H); cv.width = Math.max(1, Math.round(W * k)); cv.height = Math.max(1, Math.round(H * k)); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, cv.width, cv.height); }
        for (const q of [0.84, 0.74, 0.64, 0.54]) {
          let b = await toBlob(cv, 'image/webp', q);
          if (b && b.type !== 'image/webp') b = await toBlob(cv, 'image/jpeg', q);
          if (b && b.size <= MAXB) return b;
        }
        side = Math.round(side * 0.8);
      }
      throw new Error('image');
    } finally { URL.revokeObjectURL(url); }
  }
  async function upload(sb, uid, blob, kind) {
    const path = uid + '/' + kind + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6) + (blob.type === 'image/jpeg' ? '.jpg' : '.webp');
    const { error } = await sb.storage.from(BUCKET).upload(path, blob, { contentType: blob.type || 'image/webp', upsert: false, cacheControl: '31536000' });
    if (error) throw error;
    return sb.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
  }
  async function pickAndUpload(sb, uid, kind, opts) {
    opts = opts || {};
    const f = await new Promise((res) => { const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*'; i.onchange = () => res(i.files && i.files[0]); i.click(); });
    if (!f) return null;
    if (!/^image\//.test(f.type)) throw new Error('Pick a photo');
    const blob = await shrink(f, opts.max || 1400, !!opts.square);
    return upload(sb, uid, blob, kind);
  }
  window.PBMedia = { shrink, upload, pickAndUpload, MAXB };
})();
