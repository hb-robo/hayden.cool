export function redirect(location, headers = {}, status = 303) {
  return new Response(null, {
    status,
    headers: {
      Location: location,
      ...headers,
    },
  });
}

export function htmlResponse(html, init = {}) {
  return new Response(html, {
    ...init,
    headers: {
      "Content-Type": "text/html; charset=UTF-8",
      ...(init.headers || {}),
    },
  });
}

export function notFound() {
  return new Response("Not Found", { status: 404 });
}

export function methodNotAllowed() {
  return new Response("Method Not Allowed", { status: 405 });
}
