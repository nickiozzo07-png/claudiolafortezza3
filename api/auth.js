// Step 1 of the Decap CMS GitHub OAuth flow.
// The CMS opens a popup to /api/auth, which sends the operator to GitHub to
// approve access, then GitHub redirects back to /api/callback.
module.exports = (req, res) => {
  const { GITHUB_OAUTH_CLIENT_ID, GITHUB_OAUTH_HOST } = process.env;

  if (!GITHUB_OAUTH_CLIENT_ID) {
    res.status(500).send('Missing GITHUB_OAUTH_CLIENT_ID environment variable.');
    return;
  }

  const host = GITHUB_OAUTH_HOST || 'https://github.com';
  // Always the domain Decap actually opened this popup on (set by
  // admin/config.yml's base_url) — no env var to keep in sync by hand, and
  // no risk of the redirect landing on a different host than the opener.
  const redirectUri = `https://${req.headers.host}/api/callback`;
  const state = Math.random().toString(36).slice(2);

  res.setHeader('Set-Cookie', `decap_oauth_state=${state}; Path=/; HttpOnly; Max-Age=600; SameSite=Lax`);

  const authorizeUrl = new URL(`${host}/login/oauth/authorize`);
  authorizeUrl.searchParams.set('client_id', GITHUB_OAUTH_CLIENT_ID);
  authorizeUrl.searchParams.set('redirect_uri', redirectUri);
  authorizeUrl.searchParams.set('scope', 'repo,user');
  authorizeUrl.searchParams.set('state', state);

  res.writeHead(302, { Location: authorizeUrl.toString() });
  res.end();
};
