// One <tce-bar> with a closed root, and a frame with a closed root in every message.
function add(parent, tag, ref, text) {
  const element = document.createElement(tag);
  element.setAttribute('data-ref', ref);
  if (text) element.textContent = text;
  parent.append(element);
  return element;
}

function host(name, parent) {
  const element = document.createElement(name);
  const root = element.attachShadow({ mode: 'closed' });
  parent.append(element);
  return root;
}

const observer = new MutationObserver(() => {
  const footer = document.querySelector('[data-tid="message-pane-footer"]');
  if (footer && !document.querySelector('tce-bar')) {
    const root = host('tce-bar', footer);
    const toggle = add(root, 'button', 'toggle', 'switch');
    toggle.setAttribute('aria-checked', 'false');
    toggle.addEventListener('click', (event) => {
      if (event.isTrusted) toggle.setAttribute('aria-checked', 'true');
    });
    add(root, 'textarea', 'secure-input');
    const hidden = add(root, 'p', 'secure-error', 'hidden text');
    hidden.hidden = true;
    const covered = add(root, 'button', 'secure-send', 'covered');
    covered.style.cssText = 'position:fixed;left:300px;top:200px';
    const cover = add(root, 'div', 'status');
    cover.style.cssText = 'position:fixed;left:250px;top:150px;width:200px;height:200px';
  }
  for (const bubble of document.querySelectorAll('[data-tid="chat-pane-message"]:not([data-tce-frame])')) {
    bubble.setAttribute('data-tce-frame', 'ok');
    add(host('tce-message', bubble), 'span', 'message-text', `closed ${bubble.dataset.mid}`);
  }
});
observer.observe(document, { childList: true, subtree: true });
