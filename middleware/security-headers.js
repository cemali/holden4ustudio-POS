// middleware/security-headers.js
// Security headers + strict CORS for the POS API.
// Fixes the OWASP ZAP baseline findings:
//   CSP not set / CSP missing no-fallback directives (10038, 10055)
//   Missing anti-clickjacking header (10020)
//   Cross-domain misconfiguration, "Access-Control-Allow-Origin: *" (10098)
//   COEP / COOP missing (90004), Permissions-Policy missing (10063)
//   X-Powered-By leak (10037), X-Content-Type-Options missing (10021)
//   Storable and cacheable content (10049)
//
// Usage in index.js:
//   const { applySecurity, notFound, errorHandler } = require("./middleware/security-headers");
//   applySecurity(app);                 // right after `app` is created, before any routes
//   ...all routes...
//   app.use(notFound);                  // after ALL routes
//   app.use(errorHandler);              // very last

const helmet = require("helmet");

// Origins allowed to call the API from another site, comma-separated, e.g.
//   CORS_ORIGINS=http://localhost:3000,https://pos.holden4ustudio.com
// Leave it unset when the front end is served from the same origin (behind the
// Kubernetes Ingress / nginx), which is the normal production setup: then no
// CORS headers are sent at all and the browser's same-origin policy applies.
const allowedOrigins = (process.env.CORS_ORIGINS || "")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);

function applySecurity(app) {
  // Don't advertise the framework (X-Powered-By: Express).
  app.disable("x-powered-by");

  app.use(
    helmet({
      // This server only returns JSON and plain text, never pages with scripts or
      // forms, so the tightest possible policy is safe: load nothing, frame nothing.
      contentSecurityPolicy: {
        useDefaults: false,
        directives: {
          defaultSrc: ["'none'"],
          frameAncestors: ["'none'"], // clickjacking protection (no fallback to default-src)
          baseUri: ["'none'"],        // no fallback to default-src
          formAction: ["'none'"],     // no fallback to default-src
        },
      },
      crossOriginEmbedderPolicy: { policy: "require-corp" },
      crossOriginOpenerPolicy: { policy: "same-origin" },
      crossOriginResourcePolicy: { policy: "same-origin" },
      frameguard: { action: "deny" },
      // HSTS is set by the HTTPS Ingress, not here: the pod itself only speaks plain
      // HTTP inside the cluster, and HSTS on a plain-HTTP response is meaningless.
      strictTransportSecurity: false,
    })
  );

  app.use((req, res, next) => {
    // The app uses no browser features; switch them all off.
    res.setHeader(
      "Permissions-Policy",
      "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()"
    );
    // Sales and client data must never be stored by shared caches/proxies.
    res.setHeader("Cache-Control", "no-store");

    // Strict CORS: only echo back origins that are explicitly allowed.
    // Look the request's Origin up in OUR list and send back OUR stored copy.
    // The value written to the header is always one of our own configured
    // strings, never the attacker-controlled request header itself.
    const requestOrigin = req.headers.origin;
    let allowedOrigin = null;
    for (const candidate of allowedOrigins) {
      if (candidate === requestOrigin) allowedOrigin = candidate;
    }
    if (allowedOrigin) {
      res.setHeader("Access-Control-Allow-Origin", allowedOrigin);
      res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,DELETE");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type");
      res.setHeader("Vary", "Origin");
    }
    if (req.method === "OPTIONS") return res.sendStatus(204);
    next();
  });
}

// JSON 404 for unknown paths (e.g. /robots.txt). Without it, Express's built-in
// fallback replaces our CSP with its own "default-src 'none'" on 404 pages.
function notFound(req, res) {
  res.status(404).json({ error: "Not found" });
}

// JSON 500 that never leaks stack traces to the client.
// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  console.error(err);
  res.status(err.status || 500).json({ error: "Something went wrong" });
}

module.exports = { applySecurity, notFound, errorHandler };
