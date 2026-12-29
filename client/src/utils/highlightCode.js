// Very small syntax highlighting for the code preview:
// comments, strings and keywords get colours.
//
// It works in ONE pass over the raw code. The old version ran three
// replacements one after another, so later replacements also matched
// inside the <span> tags added by earlier ones and raw markup showed
// on the page. Here every piece is escaped first, then wrapped once.
const TOKEN =
  /(\/\/[^\n]*|#[^\n]*|<!--[\s\S]*?-->)|('(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`)|\b(const|let|var|function|return|if|else|for|while|class|public|static|void|int|print|console|def|import|from|new|await|async)\b/g;

function escapeHtml(text) {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export function highlightCode(code) {
  let result = "";
  let lastIndex = 0;
  let match;
  TOKEN.lastIndex = 0;
  while ((match = TOKEN.exec(code)) !== null) {
    result += escapeHtml(code.slice(lastIndex, match.index));
    const className = match[1]
      ? "tok-comment"
      : match[2]
        ? "tok-string"
        : "tok-keyword";
    result +=
      '<span class="' + className + '">' + escapeHtml(match[0]) + "</span>";
    lastIndex = match.index + match[0].length;
  }
  result += escapeHtml(code.slice(lastIndex));
  return result;
}
