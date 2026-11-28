import * as Iron from "iron-webcrypto";
import { escapeHtml, layout } from "./html.js";
import { redirect } from "./http.js";

const SESSION_COOKIE = "__Host-notes-session";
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

// Always Secure: browsers drop a __Host- cookie without it (and accept
// Secure cookies from http://localhost, so login works under wrangler dev).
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

export async function requireAdmin(request, env) {
  if (await isAuthenticated(request, env)) {
    return null;
  }

  return redirect("/login");
}

function loginPage(error = "") {
  return layout({
    title: "login — hayden.cool",
    body: `
    ${error ? `<p>${escapeHtml(error)}</p>` : ""}

    <form method="post" action="/login">
      <label for="password">password</label>
      <input id="password" name="password" type="password" autocomplete="current-password" required>
      <p><button type="submit">log in</button></p>
    </form>`,
  });
}

export async function handleLogin(request, env) {
  if (request.method === "GET") {
    return new Response(loginPage(), {
      headers: { "Content-Type": "text/html; charset=UTF-8" },
    });
  }

  if (request.method !== "POST") {
    return new Response("Method Not Allowed", { status: 405 });
  }

  const form = await request.formData();
  const candidate = String(form.get("password") || "");

  if (!env.ADMIN_PASSWORD || !(await passwordMatches(env.ADMIN_PASSWORD, candidate))) {
    return new Response(loginPage("Invalid password."), {
      status: 401,
      headers: { "Content-Type": "text/html; charset=UTF-8" },
    });
  }

  const password = await sessionPassword(env.ADMIN_PASSWORD);
  const sealed = await Iron.seal(
    { authenticated: true },
    password,
    sessionOptions,
  );

  return redirect("/", {
    "Set-Cookie": sessionCookie(sealed),
  });
}

export function handleLogout() {
  return redirect("/login", {
    "Set-Cookie": expiredSessionCookie(),
  });
}
