export function redirect(location, headers = {}, status = 303) {
  return new Response(null, {
    status,
    headers: {
      Location: location,
      ...headers,
    },
  });
}
