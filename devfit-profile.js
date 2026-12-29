/* Who is signed in: display name and profile photo, shared by Home and Profile.
   Load after devfit-auth.js so reads are scoped to the current account. */
(function (global) {
  'use strict';
  const PHOTO_KEY = 'devfit_photo';
  const SIZE = 192;
  const read = key => { try { return localStorage.getItem(key) || ''; } catch (_) { return ''; } };
  const json = key => { try { return JSON.parse(read(key)) || {}; } catch (_) { return {}; } };

  function name() {
    const account = json('devfit_user');
    const provider = account.name && account.name !== String(account.email || '').split('@')[0] ? account.name : '';
    return String(read('devfit_greetingName') || json('progressLog2').clientName || provider)
      .trim().replace(/\s+/g, ' ').slice(0, 40);
  }

  function initials() {
    return name().split(' ').filter(Boolean).slice(0, 2).map(part => Array.from(part)[0]).join('').toUpperCase();
  }

  function photo() {
    const data = String(json(PHOTO_KEY).d || '');
    return /^data:image\/jpeg;base64,[a-z0-9+/=]+$/i.test(data) ? data : '';
  }

  function render() {
    const data = photo();
    const text = initials() || 'DF';
    document.querySelectorAll('[data-avatar]').forEach(node => {
      let target = node.querySelector('[data-avatar-face]');
      if (!target) {
        target = document.createElement('span');
        target.setAttribute('data-avatar-face', '');
        target.setAttribute('aria-hidden', 'true');
        node.prepend(target);
      }
      target.textContent = data ? '' : text;
      target.style.backgroundImage = data ? 'url("' + data + '")' : '';
    });
  }

  function save(data) {
    // An empty photo is stored too, so removing it also reaches other devices.
    localStorage.setItem(PHOTO_KEY, JSON.stringify({ d: data, t: Date.now() }));
    render();
    global.DevFitDB?.backupPrefs?.();
  }

  // Centre-crop and shrink on the device; only the small square is ever stored.
  function setPhoto(file) {
    return new Promise((resolve, reject) => {
      if (!file || !/^image\//.test(file.type)) return reject(new Error('Choose a photo.'));
      const url = URL.createObjectURL(file);
      const image = new Image();
      const fail = message => { URL.revokeObjectURL(url); reject(new Error(message)); };
      image.onload = () => {
        const side = Math.min(image.naturalWidth, image.naturalHeight);
        if (!side) return fail('That photo could not be read.');
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = SIZE;
        const context = canvas.getContext('2d');
        context.fillStyle = '#fff';
        context.fillRect(0, 0, SIZE, SIZE);
        context.drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2,
          side, side, 0, 0, SIZE, SIZE);
        URL.revokeObjectURL(url);
        try { save(canvas.toDataURL('image/jpeg', 0.82)); resolve(); }
        catch (_) { reject(new Error('This device could not save the photo.')); }
      };
      image.onerror = () => fail('That photo format is not supported.');
      image.src = url;
    });
  }

  global.DevFitProfile = { name, initials, photo, setPhoto, removePhoto: () => save(''), render };
  addEventListener('devfit:photo-restored', render);
  addEventListener('devfit:greeting-restored', render);
  addEventListener('pageshow', render);
  document.addEventListener('DOMContentLoaded', render);
})(window);
