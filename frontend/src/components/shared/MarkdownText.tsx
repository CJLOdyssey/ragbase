import ReactMarkdown, { type Components } from 'react-markdown';

/**
 * 分块与解析文本的 Markdown 只读渲染 —— 段落保留换行，仅启用基础语法。
 *
 * 安全：不启用 rehype-raw，原始 HTML 一律按文本输出，不会执行。
 * 保真：段落使用 pre-wrap，原始换行不会被吞掉，同时标题、列表、代码块可正常排版。
 */
const components: Components = {
  p({ children }) {
    return (
      <p className="m-0 mb-2 whitespace-pre-wrap break-words last:mb-0">
        {children}
      </p>
    );
  },
  h1({ children }) {
    return <h1 className="mb-2 mt-3 text-base font-semibold first:mt-0">{children}</h1>;
  },
  h2({ children }) {
    return <h2 className="mb-2 mt-3 text-[15px] font-semibold first:mt-0">{children}</h2>;
  },
  h3({ children }) {
    return <h3 className="mb-1.5 mt-2.5 text-sm font-semibold first:mt-0">{children}</h3>;
  },
  ul({ children }) {
    return <ul className="my-2 list-outside list-disc pl-5">{children}</ul>;
  },
  ol({ children }) {
    return <ol className="my-2 list-outside list-decimal pl-5">{children}</ol>;
  },
  li({ children }) {
    return <li className="my-0.5">{children}</li>;
  },
  blockquote({ children }) {
    return (
      <blockquote className="my-2 border-l-2 border-[var(--color-border-strong)] pl-3 text-[var(--color-text-secondary)]">
        {children}
      </blockquote>
    );
  },
  code({ children, className }) {
    const isBlock = Boolean(className?.includes('language-'));
    return (
      <code
        className={
          isBlock
            ? `block overflow-x-auto rounded-md bg-[var(--color-surface-raised)] p-3 font-mono text-[13px] leading-[1.6] ${className ?? ''}`
            : 'rounded bg-[var(--color-surface-raised)] px-1 py-0.5 font-mono text-[0.92em]'
        }
      >
        {children}
      </code>
    );
  },
  pre({ children }) {
    return <pre className="m-0 whitespace-pre">{children}</pre>;
  },
  a({ href, children }) {
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="break-all text-[var(--color-accent)] underline hover:opacity-80"
      >
        {children}
      </a>
    );
  },
  table({ children }) {
    return (
      <div className="my-2 overflow-x-auto">
        <table className="w-full border-collapse text-sm">{children}</table>
      </div>
    );
  },
  th({ children }) {
    return (
      <th className="border border-[var(--color-border)] bg-[var(--color-surface-raised)] px-2 py-1 text-left font-medium">
        {children}
      </th>
    );
  },
  td({ children }) {
    return (
      <td className="border border-[var(--color-border)] px-2 py-1 align-top">
        {children}
      </td>
    );
  },
};

export default function MarkdownText({
  source,
  className = '',
  testId,
}: {
  source: string;
  className?: string;
  testId?: string;
}) {
  return (
    <div
      className={`break-words text-[var(--color-text-primary)] ${className}`.trim()}
      data-testid={testId}
    >
      <ReactMarkdown components={components}>{source}</ReactMarkdown>
    </div>
  );
}
