import type { ElementContent, Root } from 'hast';
import ReactMarkdown, { type Components } from 'react-markdown';
import { visit } from 'unist-util-visit';
import CodeBlock from './messages/LazyCodeBlock';

export function markdownComponents(t: (key: string) => string): Components {
  return {
    ul({ children, ...props }) {
      return (
        <ul className="my-2 pl-6 list-outside" {...props}>
          {children}
        </ul>
      );
    },
    ol({ children, ...props }) {
      return (
        <ol className="my-2 pl-6 list-outside list-decimal" {...props}>
          {children}
        </ol>
      );
    },
    li({ children, ...props }) {
      return (
        <li className="my-1 pl-1" {...props}>
          {children}
        </li>
      );
    },
    p({ children, ...props }) {
      return (
        <p className="m-0 mb-3 last:mb-0" {...props}>
          {children}
        </p>
      );
    },
    code({ className, children }) {
      return <CodeBlock className={className} children={children} t={t} />;
    },
    img({ src, alt }) {
      return (
        <img
          src={src}
          alt={alt}
          className="max-w-full h-auto rounded-lg border border-[var(--color-border)]"
        />
      );
    },
    a({ href, children }) {
      return (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="underline text-[var(--color-accent)] hover:opacity-80 break-all"
        >
          {children}
        </a>
      );
    },
  };
}

export function ThinkingMarkdown({
  t,
  children,
}: {
  t: (key: string) => string;
  children: string;
}) {
  return (
    <ReactMarkdown
      rehypePlugins={[rehypeLinkify]}
      components={{
        ...markdownComponents(t),
        p({ children }) {
          return <p className="m-0">{children}</p>;
        },
      }}
    >
      {children}
    </ReactMarkdown>
  );
}

const BARE_URL_RE =
  /(https?:\/\/[^\s"',)\]}]+|\/api\/attachments\/[^\s"',)\]}]+)/g;

export function rehypeLinkify() {
  return (tree: Root) => {
    visit(tree, 'text', (node, index, parent) => {
      if (
        !parent ||
        typeof node.value !== 'string' ||
        typeof index !== 'number'
      )
        return;
      if (parent.type === 'element' && parent.tagName === 'a') return;
      const parts = node.value.split(BARE_URL_RE);
      if (parts.length === 1) return;
      const children: ElementContent[] = [];
      for (const part of parts) {
        if (!part) continue;
        if (/^(https?:\/\/|\/api\/attachments\/)/.test(part)) {
          children.push({
            type: 'element',
            tagName: 'a',
            properties: {
              href: part,
              target: '_blank',
              rel: ['noopener', 'noreferrer'],
            },
            children: [{ type: 'text', value: part }],
          });
        } else {
          children.push({ type: 'text', value: part });
        }
      }
      parent.children.splice(index, 1, ...children);
      return index + children.length - 1;
    });
  };
}
