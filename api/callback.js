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

function renderMessage(status, payload) {
  return `<!doctype html><html><body><script>
(function() {
  function receiveMessage(e) {
    window.opener.postMessage(
      '${status}:github:' + JSON.stringify(${JSON.stringify(payload)}),
      e.origin
    );
    window.removeEventListener('message', receiveMessage, false);
  }
  window.addEventListener('message', receiveMessage, false);
  window.opener.postMessage('authorizing:github', '*');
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
    res.status(400).send(renderMessage('authorization:error', { message: 'Invalid or expired OAuth state.' }));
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
      res.status(400).send(renderMessage('authorization:error', { message: tokenData.error_description || 'GitHub did not return an access token.' }));
      return;
    }

    res.status(200).send(renderMessage('authorization:success', { token: tokenData.access_token, provider: 'github' }));
  } catch (err) {
    res.status(500).send(renderMessage('authorization:error', { message: 'OAuth exchange failed.' }));
  }
};
