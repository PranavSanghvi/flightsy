// Sends the help form to the contact address of whichever site hosts this folder.
// It expects /api/contact to take { name, email, message } and answer { success, error }.
const form = document.getElementById('ask'), said = document.getElementById('said'), button = form.querySelector('button');
form.addEventListener('submit', async e => {
  e.preventDefault(); button.disabled = true; said.textContent = 'Sending…';
  const f = Object.fromEntries(new FormData(form));
  try {
    const r = await fetch('/api/contact', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ _form: 'flightsy', ...f, message: `Flightsy help\n\n${f.message}` }) });
    const answer = await r.json();
    if (!answer.success) throw Error(answer.error);
    form.hidden = true; said.textContent = `Sent. We will reply to ${f.email}.`;
  } catch (err) {
    console.error(err); said.textContent = 'That did not send. Check your connection and try again.';
  }
  button.disabled = false;
});
