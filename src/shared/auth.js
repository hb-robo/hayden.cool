import * as Iron from "iron-webcrypto";
import { escapeHtml, layout } from "./html.js";
import { htmlResponse, methodNotAllowed, redirect } from "./http.js";

// One session for the whole site. The __Host- prefix makes the browser
// refuse the cookie unless it is Secure, Path=/ and has no Domain, so it
// can only ever belong to hayden.cool itself.
const SESSION_COOKIE = "__Host-session";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const encoder = new TextEncoder();

const sessionOptions = {
  ...Iron.defaults,
  ttl: SESSION_TTL_MS,
};

function parseCookies(request) {
  const header = request.headers.get("Cookie") || "";
  const cookies = {};

  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index === -1) continue;

    const name = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();

    if (name) {
      cookies[name] = value;
    }
  }

  return cookies;
}

async function sessionPassword(password) {
  return new Uint8Array(
    await crypto.subtle.digest("SHA-256", encoder.encode(password)),
  );
}

async function passwordMatches(password, candidate) {
  const expected = new Uint8Array(
    await crypto.subtle.digest("SHA-256", encoder.encode(password)),
  );

  const actual = new Uint8Array(
    await crypto.subtle.digest("SHA-256", encoder.encode(candidate)),
  );

  if (expected.length !== actual.length) {
    return false;
  }

  return crypto.subtle.timingSafeEqual(expected, actual);
}

export async function isAuthenticated(request, env) {
  const cookies = parseCookies(request);
  const sealed = cookies[SESSION_COOKIE];

  if (!sealed || !env.ADMIN_PASSWORD) {
    return false;
  }

  try {
    const password = await sessionPassword(env.ADMIN_PASSWORD);
    const session = await Iron.unseal(sealed, password, sessionOptions);

    return session?.authenticated === true;
  } catch {
    return false;
  }
}

// Always Secure: a __Host- cookie without it is dropped by the browser, and
// browsers accept Secure cookies from http://localhost, so wrangler dev works.
function sessionCookie(value) {
  return [
    `${SESSION_COOKIE}=${value}`,
    "Path=/",
    "Secure",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
  ].join("; ");
}

function expiredSessionCookie() {
  return [
    `${SESSION_COOKIE}=`,
    "Path=/",
    "Secure",
    "HttpOnly",
    "SameSite=Lax",
    "Max-Age=0",
    "Expires=Thu, 01 Jan 1970 00:00:00 GMT",
  ].join("; ");
}

// Only follow `next` to a path on this site. "//evil.example" and "/\evil"
// are treated as other hosts by browsers, so both are rejected.
function safeNext(value) {
  const next = String(value || "");

  if (!next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) {
    return "/";
  }

  return next;
}

// Returns a redirect to the login page when the request has no session,
// or null when the caller may continue.
export async function requireAuth(request, env) {
  if (await isAuthenticated(request, env)) {
    return null;
  }

  const url = new URL(request.url);
  const next = request.method === "GET" ? url.pathname + url.search : "/";

  return redirect(`/login?next=${encodeURIComponent(next)}`);
}

function loginPage(next, error = "") {
  return layout({
    title: "login — hayden.cool",
    body: `
    ${error ? `<p>${escapeHtml(error)}</p>` : ""}

    <form method="post" action="/login">
      <input type="hidden" name="next" value="${escapeHtml(next)}">
      <label for="password">password</label>
      <input id="password" name="password" type="password" autocomplete="current-password" required autofocus>
      <p><button type="submit">log in</button></p>
    </form>`,
  });
}

export async function handleLogin(request, env) {
  if (request.method === "GET") {
    const next = safeNext(new URL(request.url).searchParams.get("next"));
    return htmlResponse(loginPage(next));
  }

  if (request.method !== "POST") {
    return methodNotAllowed();
  }

  const form = await request.formData();
  const candidate = String(form.get("password") || "");
  const next = safeNext(form.get("next"));

  if (!env.ADMIN_PASSWORD || !(await passwordMatches(env.ADMIN_PASSWORD, candidate))) {
    return htmlResponse(loginPage(next, "Invalid password."), { status: 401 });
  }

  const password = await sessionPassword(env.ADMIN_PASSWORD);
  const sealed = await Iron.seal(
    { authenticated: true },
    password,
    sessionOptions,
  );

  return redirect(next, {
    "Set-Cookie": sessionCookie(sealed),
  });
}

export function handleLogout(request) {
  if (request.method !== "POST") {
    return methodNotAllowed();
  }

  return redirect("/", {
    "Set-Cookie": expiredSessionCookie(),
  });
}
