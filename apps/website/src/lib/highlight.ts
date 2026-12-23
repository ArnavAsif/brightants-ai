const TOKENS = /(\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->|\/\/ [^\n]*|\{% comment %\}[\s\S]*?\{% endcomment %\})|("(?:[^"\\\n]|\\.)*")|(\b(?:import|from|export|default|function|return|interface|const|section|endif|endfor|if|for|schema|endschema)\b|<\/?[a-z][\w-]*|@[\w-]+)|(#[0-9a-f]{3,8}\b|\b\d+(?:\.\d+)?(?:px|em|%|ms)?)/gi;

/** Colors code with spans. The text itself is only ever set as text. */
export function highlight(target: HTMLElement, code: string): void {
  const parts: (Node | string)[] = [];
  let last = 0;
  for (const match of code.matchAll(TOKENS)) {
    parts.push(code.slice(last, match.index));
    const span = document.createElement("span");
    span.className = match[1] ? "tok-com" : match[2] ? "tok-str" : match[3] ? "tok-key" : "tok-num";
    span.textContent = match[0];
    parts.push(span);
    last = match.index + match[0].length;
  }
  target.replaceChildren(...parts, code.slice(last));
}
