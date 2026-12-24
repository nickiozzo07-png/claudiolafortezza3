// Minimal GitHub OAuth provider for Decap CMS, replacing Netlify's built-in
// OAuth proxy now that the site no longer runs on Netlify.
//
// Two routes:
//   GET /auth      Decap's popup opens this first; we redirect to GitHub's
//                   own consent screen, carrying a CSRF `state` in a cookie.
//   GET /callback  GitHub redirects back here with a `code`; we exchange it
//                   server-side for an access token (client secret never
//                   reaches the browser) and hand it to the opener window
//                   using Decap's own postMessage handshake.
//
// Secrets (set with `wrangler secret put`): GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET.

function randomState() {
  return crypto.randomUUID();
}

function htmlResponse(body) {
  return new Response(body, { headers: { "Content-Type": "text/html; charset=utf-8" } });
}

async function handleAuth(url, env) {
  const scope = url.searchParams.get("scope") || "repo";
  const state = randomState();
  const redirectUri = `${url.origin}/callback`;

  const authorizeUrl = new URL("https://github.com/login/oauth/authorize");
  authorizeUrl.searchParams.set("client_id", env.GITHUB_CLIENT_ID);
  authorizeUrl.searchParams.set("redirect_uri", redirectUri);
  authorizeUrl.searchParams.set("scope", scope);
  authorizeUrl.searchParams.set("state", state);

  return new Response(null, {
    status: 302,
    headers: {
      Location: authorizeUrl.toString(),
      "Set-Cookie": `oauth_state=${state}; HttpOnly; Secure; Max-Age=600; Path=/; SameSite=Lax`,
    },
  });
}

async function handleCallback(url, request, env) {
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const cookieHeader = request.headers.get("Cookie") || "";
  const cookieState = cookieHeader.match(/oauth_state=([^;]+)/)?.[1];

  const sendError = (message) => htmlResponse(renderPage("error", { message }));

  if (!code || !state || !cookieState || state !== cookieState) {
    return sendError("Stato OAuth non valido o scaduto. Riprova il login.");
  }

  const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      client_id: env.GITHUB_CLIENT_ID,
      client_secret: env.GITHUB_CLIENT_SECRET,
      code,
      redirect_uri: `${url.origin}/callback`,
    }),
  });

  const tokenData = await tokenRes.json();
  if (!tokenRes.ok || tokenData.error || !tokenData.access_token) {
    return sendError(tokenData.error_description || "Scambio del token con GitHub fallito.");
  }

  return htmlResponse(renderPage("success", { token: tokenData.access_token }));
}

function renderPage(status, payload) {
  const content =
    status === "success"
      ? JSON.stringify({ token: payload.token, provider: "github" })
      : JSON.stringify({ message: payload.message });

  return `<!doctype html>
<html><head><meta charset="utf-8"><title>Autenticazione</title></head>
<body>
<script>
(function () {
  function receiveMessage(e) {
    if (e.data !== "authorizing:github") return;
    window.removeEventListener("message", receiveMessage);
    window.opener.postMessage(
      "authorization:github:${status}:${content.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}",
      e.origin
    );
  }
  window.addEventListener("message", receiveMessage, false);
  window.opener.postMessage("authorizing:github", "*");
})();
</script>
<p>Puoi chiudere questa finestra.</p>
</body></html>`;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/auth") return handleAuth(url, env);
    if (url.pathname === "/callback") return handleCallback(url, request, env);
    return new Response("Decap CMS OAuth provider — Studio Lafortezza", { status: 200 });
  },
};
