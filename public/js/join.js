(() => {
  const button = document.getElementById('accept');
  if (!button) return;
  button.addEventListener('click', async () => {
    const error = document.querySelector('.err');
    button.disabled = true;
    error.textContent = '';
    try {
      const res = await fetch('/api/invites/accept', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: button.dataset.token }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Something went wrong. Please try again.');
      location.href = `/trees/${data.id}?joined=1`;
    } catch (err) {
      error.textContent = err instanceof TypeError ? 'No connection. Check your internet and try again.' : err.message;
      button.disabled = false;
    }
  });
})();
