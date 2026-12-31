/* Somniel Login host adapter for Deltos.
   The login panel, identity client, and account manager are loaded at runtime
   from the canonical Somniel modules (always latest, never copied here), so
   Deltos automatically follows every Somniel Login change. This file only
   wires the panel to Deltos; if the canonical modules cannot load, Deltos
   keeps working exactly as before and the panel shows a retry message. */
(function () {
  'use strict';
  var APP = 'Deltos';
  var APP_NAME = 'your Deltos workspace';
  var KEY = 'deltos.somniel';
  var FLOATING = true;
  var OPEN_SELECTORS = [];
  var BASE = 'https://marcusdhaynes.github.io/Somniel/somniel-login/v1/';
  var PORTAL = 'https://marcusdhaynes.github.io/Somniel/somniel-login/account/';
  var RELAY = 'deltos_oauth';
  var CANONICAL_CALLBACK = 'https://marcusdhaynes.github.io/Deltos/';
  var canonical = window.top === window && location.origin + location.pathname === CANONICAL_CALLBACK;

  var panel = null, identityMod = null, accountMod = null, identity = null;
  var user = null, providers = {}, busy = false;
  var root = null, dialog = null, button = null;
  var listeners = new Set();
  var readyResolve;
  var ready = new Promise(function (r) { readyResolve = r; });

  /* Capture our OAuth return synchronously, before any app auth library can
     see the code. Only when this app started a Somniel sign-in (pending PKCE
     verifier present); other ?code= returns are left untouched. */
  var pending = null;
  try { pending = JSON.parse(sessionStorage.getItem(KEY + '.pkce.v1') || 'null'); } catch (e) {}
  var callbackCode = null, callbackError = false;
  try {
    var url = new URL(location.href);
    if (canonical && url.searchParams.has(RELAY)) {
      var nonce = url.searchParams.get(RELAY), code = url.searchParams.get('code');
      var match = pending && url.searchParams.getAll(RELAY).length === 1 &&
        /^[-A-Za-z0-9_]{32}$/.test(nonce || '') && pending.nonce === nonce &&
        /^[-A-Za-z0-9_]{43}$/.test(pending.verifier || '') &&
        Number.isFinite(pending.time) && Date.now() - pending.time >= 0 &&
        Date.now() - pending.time < 600000;
      if (match) {
        sessionStorage.removeItem(KEY + '.pkce.v1');
        if (url.searchParams.getAll('code').length === 1 && code && code.length <= 2048 &&
            !url.searchParams.has('error')) callbackCode = code;
        else callbackError = true;
      } else {
        callbackError = true;
        pending = null;
      }
      for (var k of [RELAY, 'code', 'error', 'error_description']) url.searchParams.delete(k);
      history.replaceState(null, '', url.pathname + url.search + url.hash);
    } else if (!canonical && pending && !pending.nonce && url.searchParams.has('code')) {
      callbackCode = url.searchParams.get('code');
      url.searchParams.delete('code');
      history.replaceState(null, '', url.pathname + url.search + url.hash);
    } else if (!canonical && pending && !pending.nonce && url.searchParams.has('error')) {
      callbackError = true;
      url.searchParams.delete('error');
      url.searchParams.delete('error_description');
      history.replaceState(null, '', url.pathname + url.search + url.hash);
    }
  } catch (e) {}

  function encode(bytes) {
    return btoa(String.fromCharCode.apply(null, Array.from(bytes)))
      .replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
  }
  function status(text) {
    var el = root && root.querySelector('#accountInlineStatus');
    if (el) el.textContent = text || '';
  }
  function keepConsent() {
    try { return localStorage.getItem('somniel.keepSignedIn.v1') === '1'; } catch (e) { return false; }
  }
  function emit() {
    var detail = { user: user ? { id: user.id, email: user.email || '' } : null };
    listeners.forEach(function (f) { try { f(detail); } catch (e) {} });
    window.dispatchEvent(new CustomEvent('somniel-login-change', { detail: detail }));
    if (button) button.textContent = user ? 'Somniel Account' : 'Somniel Login';
  }
  function applyKeep() {
    var box = root && root.querySelector('#keepSignedIn');
    var keep = box ? box.checked : keepConsent();
    try {
      if (keep) localStorage.setItem('somniel.keepSignedIn.v1', '1');
      else localStorage.removeItem('somniel.keepSignedIn.v1');
    } catch (e) {}
    if (identity && identityMod) {
      if (keep) identity.useStorage(localStorage, identityMod.SHARED_SESSION_KEY);
      else if (identity.sessionKey === identityMod.SHARED_SESSION_KEY) {
        identity.useStorage(sessionStorage, KEY + '.session.v1');
      }
    }
  }
  async function loadModules() {
    if (panel && identity) return true;
    try {
      var bust = '?load=' + Date.now();
      var mods = await Promise.all([
        import(BASE + 'panel.mjs' + bust),
        import(BASE + 'identity.mjs' + bust),
        import(BASE + 'account-manager.mjs' + bust)
      ]);
      panel = mods[0]; identityMod = mods[1]; accountMod = mods[2];
      if (typeof panel.mountSomnielLogin !== 'function' ||
          typeof identityMod.SomnielIdentity !== 'function') throw Error('Incompatible Somniel Login');
      var keep = keepConsent();
      identity = new identityMod.SomnielIdentity(undefined, undefined,
        keep ? localStorage : sessionStorage,
        { sessionKey: keep ? identityMod.SHARED_SESSION_KEY : KEY + '.session.v1' });
      return true;
    } catch (e) {
      panel = null; identity = null;
      return false;
    }
  }
  function ensureRoot() {
    if (!root) {
      root = document.createElement('section');
      root.id = KEY.replace(/\./g, '-') + '-mount';
      root.setAttribute('aria-live', 'polite');
    }
    return root;
  }
  function renderFallback() {
    ensureRoot();
    root.removeAttribute('data-somniel-login');
    root.innerHTML = '';
    var p = document.createElement('p');
    p.textContent = 'Somniel Login could not load. ' + APP + ' still works without it. ' +
      'Check your connection and try again, or open your Somniel account page.';
    var retry = document.createElement('button');
    retry.type = 'button'; retry.textContent = 'Try Again';
    retry.onclick = function () { init(); };
    var link = document.createElement('a');
    link.href = PORTAL; link.target = '_blank'; link.rel = 'noopener noreferrer';
    link.textContent = 'Open Somniel Account';
    root.append(p, retry, document.createElement('br'), link);
  }
  function wire() {
    root.querySelectorAll('[data-provider-id]').forEach(function (b) {
      b.addEventListener('click', function () { startProvider(b); });
    });
    var box = root.querySelector('#keepSignedIn');
    if (box) box.addEventListener('change', applyKeep);
  }
  async function render() {
    if (!panel || !identity) { renderFallback(); return; }
    ensureRoot();
    if (!root.hasAttribute('data-somniel-login')) {
      panel.mountSomnielLogin(root, { appName: APP_NAME, compact: true, inlineAccount: true });
      wire();
    }
    var box = root.querySelector('#keepSignedIn');
    if (box) box.checked = keepConsent();
    if (user) {
      var username = '';
      try { username = await accountMod.readUsername(identity, user.id); } catch (e) {}
      try {
        panel.showSomnielAccount(root, {
          identity: identity, user: user, username: username,
          providers: providers, onSignOut: signOut
        });
        return;
      } catch (e) { /* fall through to sign-in view */ }
    }
    panel.showSomnielSignIn(root);
    if (panel.applyProviderAvailability) panel.applyProviderAvailability(root, providers, busy);
  }
  async function startProvider(b) {
    if (busy || !identity) return;
    var info = (panel.PROVIDERS || []).find(function (p) { return p.id === b.dataset.providerId; });
    var provider = info && info.auth;
    if (!provider || providers[provider] !== true) {
      status('That sign-in option is not configured yet.');
      return;
    }
    busy = true;
    if (panel.applyProviderAvailability) panel.applyProviderAvailability(root, providers, true);
    try {
      providers = await identity.providers();
      if (providers[provider] !== true) throw Error('That sign-in option is not configured yet.');
      applyKeep();
      status('Opening secure sign-in…');
      var verifier = encode(crypto.getRandomValues(new Uint8Array(32)));
      var challenge = encode(new Uint8Array(
        await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
      if (canonical) {
        var nonce = encode(crypto.getRandomValues(new Uint8Array(24)));
        sessionStorage.setItem(KEY + '.pkce.v1', JSON.stringify({ verifier, nonce, time: Date.now() }));
        var params = new URLSearchParams({ [RELAY]: '1', origin: location.origin, nonce, provider, challenge });
        location.assign(PORTAL + '#' + params.toString());
      } else {
        sessionStorage.setItem(KEY + '.pkce.v1', JSON.stringify({ verifier, time: Date.now() }));
        location.assign(identityMod.oauthURL(provider, location.origin + location.pathname, challenge));
      }
    } catch (e) {
      busy = false;
      status((e && e.message) || 'Sign-in could not start.');
      if (panel.applyProviderAvailability) panel.applyProviderAvailability(root, providers, false);
    }
  }
  async function refreshUser() {
    user = (identity && identity.signedIn) ? await identity.getUser() : null;
    emit();
    await render();
  }
  async function signOut() {
    var shared = identity && identityMod && identity.sessionKey === identityMod.SHARED_SESSION_KEY;
    try { if (identity) await identity.signOut(); } catch (e) {}
    if (shared) { try { localStorage.removeItem(identityMod.SHARED_SESSION_KEY); } catch (e) {} }
    user = null;
    emit();
    await render();
    status('Signed out.');
  }
  function ensureDialog() {
    if (dialog) return dialog;
    dialog = document.createElement('dialog');
    dialog.id = KEY.replace(/\./g, '-') + '-dialog';
    dialog.setAttribute('aria-label', 'Somniel Login');
    dialog.style.cssText = 'width:min(680px,calc(100vw - 24px));max-height:calc(100dvh - 24px);' +
      'overflow:auto;border:0;padding:0;background:transparent';
    var close = document.createElement('button');
    close.type = 'button'; close.textContent = '✕ Close';
    close.style.cssText = 'display:block;margin:0 0 8px auto;padding:8px 14px;border-radius:999px;' +
      'border:1px solid #57618c;background:#20294b;color:#f5f4ff;cursor:pointer;font:inherit';
    close.onclick = function () { dialog.close(); };
    dialog.append(close, ensureRoot());
    dialog.addEventListener('click', function (e) { if (e.target === dialog) dialog.close(); });
    document.body.append(dialog);
    return dialog;
  }
  function openDialog() {
    ensureDialog();
    if (root.parentNode !== dialog) dialog.append(root);
    if (!dialog.open) dialog.showModal();
    render();
  }
  function mountInto(el) {
    if (!el) return;
    el.append(ensureRoot());
    render();
  }
  function buildUi() {
    if (!document.body) return;
    if (FLOATING && !button) {
      button = document.createElement('button');
      button.type = 'button';
      button.id = KEY.replace(/\./g, '-') + '-button';
      button.textContent = user ? 'Somniel Account' : 'Somniel Login';
      button.style.cssText = 'position:fixed;left:14px;bottom:14px;z-index:9999;padding:9px 16px;' +
        'border-radius:999px;border:1px solid #57618c;background:#20294bee;color:#f5f4ff;' +
        'cursor:pointer;font:600 13px system-ui,sans-serif;box-shadow:0 4px 18px #0006';
      button.onclick = openDialog;
      document.body.append(button);
    }
    if (OPEN_SELECTORS.length) {
      document.addEventListener('click', function (e) {
        var hit = e.target && e.target.closest && e.target.closest(OPEN_SELECTORS.join(','));
        if (!hit) return;
        e.preventDefault();
        e.stopPropagation();
        openDialog();
      }, true);
    }
  }
  async function init() {
    var ok = await loadModules();
    if (!ok) { renderFallback(); readyResolve(false); return false; }
    ensureRoot();
    await render();
    identity.providers().then(function (p) {
      providers = p;
      if (!user) render();
    }).catch(function () {});
    try {
      if (callbackCode && pending && pending.verifier) {
        await identity.exchangeCode(callbackCode, pending.verifier);
        sessionStorage.removeItem(KEY + '.pkce.v1');
        callbackCode = null;
        await refreshUser();
        if (FLOATING || OPEN_SELECTORS.length) openDialog();
      } else if (callbackError) {
        if (!canonical) sessionStorage.removeItem(KEY + '.pkce.v1');
        callbackError = false;
        await render();
        status('Sign-in could not be completed. Please try again.');
        if (FLOATING || OPEN_SELECTORS.length) openDialog();
      } else if (await identity.restore().catch(function () { return false; })) {
        await refreshUser();
      }
    } catch (e) {
      user = null;
      emit();
      await render();
      status('Your sign-in could not be completed. Please try again.');
    }
    readyResolve(true);
    return true;
  }

  window.DeltosSomniel = {
    ready: ready,
    open: openDialog,
    mountInto: mountInto,
    user: function () { return user ? { id: user.id, email: user.email || '' } : null; },
    token: async function () {
      await ready;
      if (!identity) throw Error('Somniel Login is unavailable right now.');
      return identity.authenticatedToken();
    },
    signOut: signOut,
    onChange: function (f) {
      listeners.add(f);
      return function () { listeners.delete(f); };
    }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', buildUi);
  } else {
    buildUi();
  }
  init();
})();
