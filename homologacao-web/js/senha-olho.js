// Olhinho para ver a senha: acrescenta um botão em todo campo de senha da página.
(() => {
  const eye = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>';
  const eyeOff = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.9 17.9A10.4 10.4 0 0 1 12 19c-6.4 0-10-7-10-7a18.7 18.7 0 0 1 4.1-5M9.9 5.2A9.6 9.6 0 0 1 12 5c6.4 0 10 7 10 7a18.6 18.6 0 0 1-2.2 3.2M1 1l22 22"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>';
  const fields = [];
  function setup(input) {
    if (input.closest('.senha-campo')) return;
    const wrap = document.createElement('span');
    wrap.className = 'senha-campo';
    input.replaceWith(wrap);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'senha-olho';
    const paint = () => {
      const visible = input.type === 'text';
      button.innerHTML = visible ? eyeOff : eye;
      button.setAttribute('aria-label', visible ? 'Ocultar senha' : 'Mostrar senha');
      button.setAttribute('aria-pressed', String(visible));
    };
    button.addEventListener('click', () => {
      input.type = input.type === 'password' ? 'text' : 'password';
      paint();
      input.focus({preventScroll: true});
    });
    wrap.append(input, button);
    fields.push({input, paint});
    paint();
  }
  function hideAll() {
    for (const {input, paint} of fields) { if (input.type === 'text') { input.type = 'password'; paint(); } }
  }
  document.querySelectorAll('input[type=password]').forEach(setup);
  document.addEventListener('submit', hideAll, true);
  window.addEventListener('pagehide', hideAll);
})();
