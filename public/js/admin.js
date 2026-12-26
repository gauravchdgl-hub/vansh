(() => {
  const toast = document.getElementById('toast');
  let timer;

  function say(text, bad = false) {
    toast.textContent = text;
    toast.classList.toggle('bad', bad);
    toast.hidden = false;
    clearTimeout(timer);
    timer = setTimeout(() => (toast.hidden = true), bad ? 9000 : 4000);
  }

  async function call(method, path, body) {
    const file = body instanceof Blob;
    let res;
    try {
      res = await fetch(path, {
        method,
        headers: body ? { 'Content-Type': file ? body.type : 'application/json' } : {},
        body: file ? body : body && JSON.stringify(body),
      });
    } catch {
      throw new Error('No connection. Check your internet and try again.');
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Something went wrong. Please try again.');
    return data;
  }

  const upload = (file) => {
    if (file.size > 4 * 1024 * 1024) throw new Error('Use a picture smaller than 4 MB.');
    return call('POST', '/api/admin/media', file);
  };

  function values(form) {
    const data = {};
    for (const el of form.elements) {
      if (!el.name || el.type === 'file') continue;
      if (el.type === 'radio') {
        if (el.checked) data[el.name] = el.value;
      } else data[el.name] = el.type === 'checkbox' ? el.checked : el.value;
    }
    return data;
  }

  const after = (element, message) => {
    if ('stay' in element.dataset) return say(message);
    sessionStorage.setItem('said', message);
    location.reload();
  };

  document.addEventListener('submit', async (event) => {
    const form = event.target;
    if (!form.dataset.api) return;
    event.preventDefault();
    const button = event.submitter || form.querySelector('button:not([type=button])');
    button.disabled = true;
    try {
      const data = await call(form.dataset.method || 'POST', form.dataset.api, values(form));
      if (data.go) location.href = data.go;
      else after(form, data.message || 'Saved.');
    } catch (err) {
      say(err.message, true);
    }
    button.disabled = false;
  });

  document.addEventListener('click', async (event) => {
    const button = event.target.closest('button[data-call], button[data-preview]');
    if (!button) return;
    if (button.dataset.sure && !button.dataset.asked) {
      button.dataset.asked = '1';
      button.textContent = button.dataset.sure;
      return;
    }
    button.disabled = true;
    try {
      if ('preview' in button.dataset) {
        const { html } = await call('POST', '/api/admin/preview', { body: document.getElementById('body').value });
        document.getElementById('preview').innerHTML = html;
        document.getElementById('preview').hidden = false;
      } else {
        const data = await call(
          button.dataset.method || 'POST',
          button.dataset.call,
          button.dataset.body ? JSON.parse(button.dataset.body) : undefined,
        );
        if (button.dataset.go) location.href = button.dataset.go;
        else after(button, data.message || 'Done.');
      }
    } catch (err) {
      say(err.message, true);
    }
    button.disabled = false;
  });

  document.addEventListener('change', async (event) => {
    const input = event.target;
    if (input.type !== 'file' || !input.files[0]) return;
    try {
      say('Uploading the picture…');
      const { url } = await upload(input.files[0]);
      if (input.dataset.into) {
        document.getElementById(input.dataset.into).value = url;
        document.getElementById(`${input.dataset.into}-img`).src = url;
        say('Picture uploaded. Press Save to use it.');
      } else {
        const body = document.getElementById('body');
        body.setRangeText(`\n\n![Picture](${url})\n\n`, body.selectionStart, body.selectionEnd, 'end');
        say('Picture added to the text.');
      }
    } catch (err) {
      say(err.message, true);
    }
    input.value = '';
  });

  document.addEventListener('focusin', (event) => {
    if (event.target.matches('input[readonly]')) event.target.select();
  });

  const said = sessionStorage.getItem('said');
  if (said) {
    sessionStorage.removeItem('said');
    say(said);
  }
})();
