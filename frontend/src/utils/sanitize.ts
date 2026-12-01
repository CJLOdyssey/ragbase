import DOMPurify from 'dompurify';

// 新开标签页的链接强制 noopener+noreferrer：白名单允许 target/_blank，
// 若不强制 rel，LLM/用户内容生成的 <a target="_blank"> 存在 tabnabbing 隐患。
DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName === 'A') {
    const target = node.getAttribute('target');
    if (target && target.toLowerCase() === '_blank') {
      node.setAttribute('rel', 'noopener noreferrer');
    }
  }
});

/**
 * 渲染前净化 HTML。安全决策：仅保留文本格式/布局标签和安全属性的白名单 ——
 * script、iframe 和内联事件处理器会被 DOMPurify 剥离。
 */
export function sanitizeHtml(dirty: string): string {
  return DOMPurify.sanitize(dirty, {
    ALLOWED_TAGS: [
      'b',
      'i',
      'em',
      'strong',
      'a',
      'p',
      'br',
      'ul',
      'ol',
      'li',
      'code',
      'pre',
      'blockquote',
      'h1',
      'h2',
      'h3',
      'h4',
      'h5',
      'h6',
      'hr',
      'table',
      'thead',
      'tbody',
      'tr',
      'th',
      'td',
      'span',
      'div',
      'img',
    ],
    ALLOWED_ATTR: [
      'href',
      'target',
      'rel',
      'src',
      'alt',
      'class',
      'width',
      'height',
    ],
  });
}
