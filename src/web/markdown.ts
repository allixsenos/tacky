// Shows CHANGELOG.md and PRIVACY.md. It reads only the Markdown that release-please
// and we write there: headings, lists, plain lines, **bold** and [links](https://...).
import { el } from './el.ts';

const inline = (text: string) => text.split(/(\[[^\]]+\]\(https:[^)\s]+\)|\*\*[^*]+\*\*)/).map(part => {
  const link = part.match(/^\[(.+)\]\((.+)\)$/);
  if (link) return el('a', { href: link[2], target: '_blank', rel: 'noopener' }, link[1]);
  return part.startsWith('**') ? el('strong', {}, part.slice(2, -2)) : part;
});

export function renderMarkdown(markdown: string): HTMLElement {
  const body = el('div', { className: 'picker-body reading' });
  for (const line of markdown.split('\n')) {
    const [, mark, text] = line.match(/^(#{1,3}|[*-])\s+(.*)$/) ?? [, '', line.trim()];
    if (!text || mark === '#') continue;
    if (mark === '##') body.append(el('h3', {}, ...inline(text)));
    else if (mark === '###') body.append(el('h4', {}, ...inline(text)));
    else if (!mark) body.append(el('p', {}, ...inline(text)));
    else {
      if (body.lastElementChild?.tagName !== 'UL') body.append(el('ul'));
      body.lastElementChild!.append(el('li', {}, ...inline(text)));
    }
  }
  return body;
}
