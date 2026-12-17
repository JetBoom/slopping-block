import { marked } from 'marked';
import DOMPurify from 'dompurify';

marked.setOptions({ gfm: true, breaks: false });

/** Markdown → HTML that is safe to {@html}: AI-written files are untrusted. */
export function renderMarkdown(src: string): string {
	const html = marked.parse(src, { async: false }) as string;
	return DOMPurify.sanitize(html, { USE_PROFILES: { html: true }, FORBID_TAGS: ['style', 'form', 'input'] });
}
