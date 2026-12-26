(() => {
  const $ = (selector) => document.querySelector(selector);
  const face = $('#wface');
  const plain = face.innerHTML;
  let photo = null;
  let preview = face.dataset.photo;

  const gender = () => $('[name=wg]:checked').value;

  function paint() {
    face.className = `av ${gender()}`;
    const letter = $('#wname').value.trim()[0];
    face.replaceChildren();
    if (preview) {
      const img = new Image();
      img.alt = '';
      img.src = preview;
      face.append(img);
    } else if (letter) face.textContent = letter.toUpperCase();
    else face.innerHTML = plain;
  }

  function shrink(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const side = Math.min(img.width, img.height);
        canvas.width = canvas.height = 600;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, 600, 600);
        ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 600, 600);
        URL.revokeObjectURL(url);
        canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('This photo could not be opened.'))), 'image/jpeg', 0.85);
      };
      img.onerror = () => reject(new Error('This photo could not be opened. Try a JPG or PNG.'));
      img.src = url;
    });
  }

  async function call(method, path, body) {
    const blob = body instanceof Blob;
    const res = await fetch(path, {
      method,
      headers: { 'Content-Type': blob ? body.type : 'application/json' },
      body: blob ? body : JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Something went wrong. Please try again.');
    return data;
  }

  $('#start').addEventListener('input', paint);
  $('#wphoto').addEventListener('change', async (event) => {
    const file = event.target.files[0];
    if (!file) return;
    try {
      photo = await shrink(file);
      preview = URL.createObjectURL(photo);
      $('#werr').textContent = '';
      paint();
    } catch (err) {
      $('#werr').textContent = err.message;
    }
  });

  $('#start').addEventListener('submit', async (event) => {
    event.preventDefault();
    const name = $('#wname').value.trim();
    if (!name) {
      $('#werr').textContent = 'Enter your name to start.';
      return;
    }
    const button = $('#start .go');
    button.disabled = true;
    try {
      const url = photo ? (await call('POST', '/api/profile/photo', photo)).url : '';
      photo = null;
      await call('PUT', '/api/profile', { name, gender: gender(), photo: url });
      const { id } = await call('POST', '/api/trees', {});
      location.href = `/trees/${id}`;
    } catch (err) {
      $('#werr').textContent = err instanceof TypeError ? 'No connection. Check your internet and try again.' : err.message;
      button.disabled = false;
    }
  });

  paint();
})();
