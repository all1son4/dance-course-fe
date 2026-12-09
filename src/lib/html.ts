const ENTITIES: Record<string, string> = {
  '"': "&quot;",
  "&": "&amp;",
  "'": "&#39;",
  "<": "&lt;",
  ">": "&gt;",
};

/**
 * Text put into HTML or XML, in a text node or a quoted attribute: the emails,
 * Telegram's HTML mode (it reads numeric entities and &quot;) and the sitemap.
 */
export const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/gu, (character) => ENTITIES[character]!);
