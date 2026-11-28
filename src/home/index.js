import { layout } from "../shared/html.js";

export function renderHome() {
  const html = layout({
    title: "hayden.cool",
    body: `
    <ul class="sections">
      <li><a href="/blog">blog</a> <span class="muted">— a microblog about my life</span></li>
      <li><a href="/ow">ow</a> <span class="muted">— overwatch practice tracker</span></li>
    </ul>`,
  });

  return new Response(html, {
    headers: { "Content-Type": "text/html; charset=UTF-8" },
  });
}
