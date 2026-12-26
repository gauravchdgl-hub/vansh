const escape = (value) => String(value).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const SAFE_LINK = /^(https?:\/\/|mailto:|tel:|\/(?!\/)|#)[^\s"'<>]*$/i;

function inline(line) {
  return escape(line)
    .replace(/!\[([^\]]*)\]\((\/media\/[a-f0-9]{24})\)/g, '<img src="$2" alt="$1" loading="lazy">')
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (all, label, url) =>
      SAFE_LINK.test(url) && !url.includes('&#3') ? `<a href="${url}">${label}</a>` : label,
    )
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
}

/** Turns the simple page format of the admin panel into safe HTML. */
function render(source) {
  const out = [];
  let list = false;
  let lines = [];
  const flush = () => {
    if (lines.length) out.push(`<p>${lines.map(inline).join('<br>')}</p>`);
    lines = [];
  };
  for (const raw of String(source).replace(/\r/g, '').split('\n')) {
    const line = raw.trim();
    const item = /^[-*] (.+)/.exec(line);
    const heading = /^(#{2,3}) (.+)/.exec(line);
    if (item || heading || !line) flush();
    if (list && !item) {
      out.push('</ul>');
      list = false;
    }
    if (heading) out.push(`<h${heading[1].length}>${inline(heading[2])}</h${heading[1].length}>`);
    else if (item) {
      if (!list) out.push('<ul>');
      list = true;
      out.push(`<li>${inline(item[1])}</li>`);
    } else if (line) lines.push(line);
  }
  flush();
  if (list) out.push('</ul>');
  return out.join('\n');
}

module.exports = { render };
