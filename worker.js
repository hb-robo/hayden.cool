import { handleBlog } from "./src/blog/index.js";
import { renderHome } from "./src/home/index.js";
import { handleOw } from "./src/ow/index.js";
import { handleLogin, handleLogout } from "./src/shared/auth.js";
import { redirect } from "./src/shared/http.js";

function inSection(path, prefix) {
  return path === prefix || path.startsWith(`${prefix}/`);
}

// URLs from before the blog moved under /blog. Permanent redirects so feed
// readers and old links update themselves; the #note-… fragment survives.
function legacyRedirect(url) {
  const path = url.pathname;

  if (path === "/" && url.searchParams.has("note")) {
    return redirect(`/blog${url.search}`, {}, 301);
  }

  if (path === "/feed.xml") {
    return redirect("/blog/feed.xml", {}, 301);
  }

  if (path === "/admin/login") {
    return redirect("/login", {}, 301);
  }

  if (inSection(path, "/admin")) {
    return redirect("/blog/admin", {}, 301);
  }

  return null;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    const legacy = legacyRedirect(url);
    if (legacy) return legacy;

    if (path === "/login") {
      return handleLogin(request, env);
    }

    if (path === "/logout") {
      return handleLogout(request);
    }

    if (inSection(path, "/blog")) {
      return handleBlog(request, env, url);
    }

    if (inSection(path, "/ow")) {
      return handleOw(request, env, url);
    }

    if (path === "/" && request.method === "GET") {
      return renderHome();
    }

    return env.ASSETS.fetch(request);
  },
};
