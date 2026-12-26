(() => {
  async function send(form) {
    const button = form.querySelector('button:not([type=button])');
    const error = form.querySelector('.err');
    error.textContent = '';
    button.disabled = true;
    try {
      const res = await fetch(form.dataset.api, {
        method: form.dataset.method || 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(Object.fromEntries(new FormData(form))),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Something went wrong. Please try again.');
      if (form.dataset.done) {
        const note = document.createElement('p');
        note.className = 'ok';
        note.setAttribute('role', 'status');
        note.textContent = form.dataset.done;
        form.replaceWith(note);
        return;
      }
      location.href = 'treeNext' in form.dataset ? `/trees/${data.id}` : form.dataset.next;
    } catch (err) {
      error.textContent = err instanceof TypeError ? 'No connection. Check your internet and try again.' : err.message;
      button.disabled = false;
    }
  }

  document.addEventListener('submit', (event) => {
    if (!event.target.matches('form[data-api]')) return;
    event.preventDefault();
    send(event.target);
  });

  document.addEventListener('click', async (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.open) {
      const dialog = document.getElementById(button.dataset.open);
      if (button.dataset.tree) {
        dialog.querySelector('form').dataset.api = `/api/trees/${button.dataset.tree}`;
        dialog.querySelector('input').value = button.dataset.name;
      }
      dialog.showModal();
    }
    if ('close' in button.dataset) button.closest('dialog').close();
    if ('logout' in button.dataset) {
      await fetch('/api/logout', { method: 'POST' }).catch(() => {});
      location.href = '/';
    }
  });

  addEventListener('pageshow', (event) => event.persisted && location.reload());
})();
