// Step 2 of the Decap CMS GitHub OAuth flow.
// GitHub redirects here with a ?code=...; we exchange it for an access token
// and hand it to the CMS popup via postMessage, per Decap's github backend
// OAuth client protocol (https://decapcms.org/docs/backends-overview/).
function parseCookies(header) {
  const out = {};
  (header || '').split(';').forEach((part) => {
    const i = part.indexOf('=');
    if (i === -1) return;
    out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  });
  return out;
}

function renderMessage(status, payload, visibleText) {
  // Matches decap-cms-lib-auth's NetlifyAuthenticator exactly (verified
  // against its published source): the opener is listening for the literal
  // string "authorizing:github" and, on receiving it, echoes it straight
  // back to this popup — only THEN does it start listening for the real
  // "authorization:github:<status>:<payload>" result. Skipping that
  // handshake means the opener never attaches its real listener, so the
  // result message (even if delivered) is silently ignored.
  const message = `authorization:github:${status}:` + JSON.stringify(payload);
  return `<!doctype html><html><body style="font-family:sans-serif;padding:2rem;color:#1a2e35">
<p>${visibleText}</p>
<pre id="debug" style="background:#f4f7f8;padding:1rem;border-radius:8px;white-space:pre-wrap;word-break:break-all;font-size:12px"></pre>
<script>
(function() {
  var dbg = document.getElementById('debug');
  function log(line) { dbg.textContent += new Date().toLocaleTimeString() + ' ' + line + '\\n'; }
  log('window.opener presente: ' + (!!window.opener));
  var iv;
  window.addEventListener('message', function(e) {
    log('RICEVUTO da popup: origin=' + e.origin + ' data=' + e.data);
  }, false);
  function receiveMessage(e) {
    log('-> handshake ricevuto, rispondo col risultato');
    clearInterval(iv);
    window.opener.postMessage(${JSON.stringify(message)}, e.origin);
    window.removeEventListener('message', receiveMessage, false);
  }
  window.addEventListener('message', receiveMessage, false);
  var tries = 0;
  iv = setInterval(function() {
    if (window.opener) {
      window.opener.postMessage('authorizing:github', '*');
      log('inviato "authorizing:github" (tentativo ' + (tries+1) + ')');
    }
    tries++;
    if (tries > 8) { clearInterval(iv); log('STOP tentativi handshake.'); }
  }, 400);
})();
</script></body></html>`;
}

module.exports = async (req, res) => {
  const { GITHUB_OAUTH_CLIENT_ID, GITHUB_OAUTH_CLIENT_SECRET, GITHUB_OAUTH_HOST } = process.env;
  const host = GITHUB_OAUTH_HOST || 'https://github.com';

  const url = new URL(req.url, `https://${req.headers.host}`);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const cookies = parseCookies(req.headers.cookie);

  res.setHeader('Content-Type', 'text/html');

  if (!GITHUB_OAUTH_CLIENT_ID || !GITHUB_OAUTH_CLIENT_SECRET) {
    res.status(500).send('Missing GitHub OAuth app environment variables.');
    return;
  }
  if (!code || !state || state !== cookies.decap_oauth_state) {
    res.status(400).send(renderMessage(
      'error',
      { message: 'Invalid or expired OAuth state.' },
      'Sessione di login scaduta o non valida. Chiudi questa finestra e riprova.'
    ));
    return;
  }

  try {
    const tokenRes = await fetch(`${host}/login/oauth/access_token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        client_id: GITHUB_OAUTH_CLIENT_ID,
        client_secret: GITHUB_OAUTH_CLIENT_SECRET,
        code,
      }),
    });
    const tokenData = await tokenRes.json();

    if (!tokenData.access_token) {
      res.status(400).send(renderMessage(
        'error',
        { message: tokenData.error_description || 'GitHub did not return an access token.' },
        'GitHub non ha restituito un token valido: ' + (tokenData.error_description || tokenData.error || 'errore sconosciuto') + '. Chiudi questa finestra e riprova.'
      ));
      return;
    }

    res.status(200).send(renderMessage(
      'success',
      { token: tokenData.access_token, provider: 'github' },
      'Accesso riuscito. Questa finestra si chiuderà da sola tra un istante...'
    ));
  } catch (err) {
    res.status(500).send(renderMessage(
      'error',
      { message: 'OAuth exchange failed.' },
      'Errore di comunicazione con GitHub. Chiudi questa finestra e riprova.'
    ));
  }
};
