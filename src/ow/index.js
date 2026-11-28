import { layout } from "../shared/html.js";
import { htmlResponse, notFound, redirect } from "../shared/http.js";

const SECTION = { name: "ow", href: "/ow" };

// Placeholder until phase 1: gives the router a real /ow section to hand off to.
export async function handleOw(request, env, url) {
  if (url.pathname === "/ow/") {
    return redirect("/ow", {}, 301);
  }

  if (url.pathname === "/ow" && request.method === "GET") {
    return htmlResponse(
      layout({
        title: "ow — hayden.cool",
        section: SECTION,
        body: `<p class="muted">overwatch practice tracker. nothing logged yet.</p>`,
      }),
    );
  }

  return notFound();
}
