document.querySelector('form').addEventListener('submit', event => {
  event.preventDefault();
  event.currentTarget.reset();
  document.querySelector('output').textContent = 'Preview only. Nothing has been sent.';
});
