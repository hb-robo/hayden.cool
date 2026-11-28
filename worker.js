import { handleBlog } from "./src/blog/index.js";
import { renderHome } from "./src/home/index.js";
import { handleOw } from "./src/ow/index.js";
import { handleLogin, handleLogout } from "./src/shared/auth.js";
import { redirect } from "./src/shared/http.js";

function inSection(path, prefix) {
  return path === prefix || path.startsWith(`${prefix}/`);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    // Old blog URLs, kept working for links and feed readers.
    if (path === "/" && url.searchParams.has("note")) {
      return redirect(`/blog${url.search}`, {}, 301);
    }

    if (path === "/feed.xml") {
      return redirect("/blog/feed.xml", {}, 301);
    }

    if (path === "/login") {
      return handleLogin(request, env);
    }

    if (path === "/logout" && request.method === "POST") {
      return handleLogout();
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
