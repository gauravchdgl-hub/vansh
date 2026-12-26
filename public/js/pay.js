(() => {
  const button = document.getElementById('pay');
  const error = document.querySelector('.err');

  async function call(path, body) {
    const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Something went wrong. Please try again.');
    return data;
  }

  function fail(err) {
    error.textContent = err instanceof TypeError ? 'No connection. Check your internet and try again.' : err.message;
    button.disabled = false;
  }

  async function finish(order, answer) {
    button.textContent = 'Confirming the payment…';
    try {
      await call('/api/payments/confirm', { order, payment: answer.razorpay_payment_id, signature: answer.razorpay_signature });
      location.href = '/families';
    } catch (err) {
      fail(err);
      button.disabled = true;
    }
  }

  button.addEventListener('click', async () => {
    error.textContent = '';
    button.disabled = true;
    try {
      if (!window.Razorpay) throw new Error('The payment window could not be opened. Reload the page and try again.');
      const order = await call('/api/payments/order', { plan: button.dataset.plan });
      const checkout = new window.Razorpay({
        key: order.key,
        order_id: order.order,
        amount: order.amount,
        currency: order.currency,
        name: order.name,
        description: order.description,
        prefill: order.prefill,
        theme: { color: '#1c3829' },
        handler: (answer) => finish(order.order, answer),
        modal: { ondismiss: () => (button.disabled = false) },
      });
      checkout.open();
    } catch (err) {
      fail(err);
    }
  });
})();
