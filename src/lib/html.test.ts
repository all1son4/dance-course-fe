import assert from "node:assert/strict";
import test from "node:test";

import { escapeHtml } from "@/lib/html";

// Every email, Telegram post and the sitemap escape through this one function.
test("text escapes exactly the five HTML specials", () => {
  assert.equal(
    escapeHtml(`Tom & "Jerry" <b>'s</b> &amp;`),
    "Tom &amp; &quot;Jerry&quot; &lt;b&gt;&#39;s&lt;/b&gt; &amp;amp;",
  );
  assert.equal(escapeHtml("Żółć — «ёлка» 💃"), "Żółć — «ёлка» 💃");
  assert.equal(escapeHtml(""), "");
});
