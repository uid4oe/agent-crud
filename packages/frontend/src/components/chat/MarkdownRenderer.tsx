import { Check, Copy } from "lucide-react";
import { isValidElement, memo, type ReactNode, useCallback, useMemo } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { useOptionalToast } from "../../app/providers/ToastProvider";
import { useCopyFeedback } from "../../hooks";
import { getSafeHref, stabilizeStreamingMarkdown } from "../../lib/markdown";
import { cn } from "../../lib/utils";

export type MarkdownVariant = "chat" | "note";

const REMARK_PLUGINS = [remarkGfm];

function strictUrlTransform(url: string): string {
  return getSafeHref(url) ?? "";
}

function extractNodeText(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(extractNodeText).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) {
    return extractNodeText(node.props.children);
  }
  return "";
}

function CodeBlock({
  language,
  code,
  compact = false,
}: {
  language: string;
  code: string;
  compact?: boolean;
}) {
  const toast = useOptionalToast();
  const handleCopyError = useCallback(() => {
    toast?.addToast("Couldn't copy to clipboard. Please copy manually.", "error");
  }, [toast]);
  const { copied, copy } = useCopyFeedback({
    timeoutMs: 1800,
    onError: handleCopyError,
  });

  const handleCopy = () => {
    void copy(code);
  };

  return (
    <div
      data-code-block=""
      className={cn(
        "rounded-xl bg-surface text-ink overflow-hidden border border-gray-200/80",
        compact ? "my-2.5" : "my-4",
      )}
    >
      <div className="px-3.5 py-1.5 bg-surface-code text-xs font-medium text-gray-600 flex justify-between items-center">
        <span className="uppercase tracking-wider text-[11px]">{language || "Code"}</span>
        <button
          type="button"
          onClick={handleCopy}
          aria-label={copied ? "Copied code" : "Copy code"}
          className="inline-flex items-center justify-center gap-1 min-h-[44px] min-w-[44px] [@media(pointer:fine)]:min-h-0 [@media(pointer:fine)]:min-w-0 px-2 py-0.5 rounded-md hover:bg-black/5 text-gray-600 hover:text-gray-900 transition-colors"
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-800" aria-hidden="true" />
              <span className="text-emerald-800">Copied</span>
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <span className="sr-only" aria-live="polite" aria-atomic="true">
        {copied ? "Copied to clipboard" : ""}
      </span>
      <pre
        tabIndex={0}
        role="region"
        aria-label={language ? `${language} code block` : "Code block"}
        className="m-0 overflow-x-auto focus-visible:outline focus-visible:outline-2 focus-visible:outline-purple-text focus-visible:outline-offset-[-2px]"
      >
        <code
          className={cn("block font-mono whitespace-pre", compact ? "p-3 text-xs" : "p-4 text-sm")}
        >
          {code}
        </code>
      </pre>
    </div>
  );
}

function buildComponents(variant: MarkdownVariant): Components {
  const isChat = variant === "chat";
  const textSize = isChat ? "text-[15px]" : "text-[13.5px]";
  const textColor = isChat ? "text-ink" : "text-ink-secondary";

  // In chat variant, shift markdown headings down by one level (h1 -> h2, h2 -> h3, ...)
  // so ChatPage preserves a single page-level h1 while keeping identical visual sizing.
  const renderHeading = (level: 1 | 2 | 3 | 4 | 5 | 6, children: ReactNode) => {
    if (isChat) {
      const chatClasses: Record<1 | 2 | 3 | 4 | 5 | 6, string> = {
        1: "text-xl font-semibold tracking-tight mt-6 mb-3 first:mt-0 text-ink break-words",
        2: "text-lg font-semibold tracking-tight mt-5 mb-2 first:mt-0 text-ink break-words",
        3: "text-base font-semibold tracking-tight mt-4 mb-2 first:mt-0 text-ink break-words",
        4: "text-[15px] font-semibold mt-3.5 mb-1.5 first:mt-0 text-ink break-words",
        5: "text-sm font-semibold mt-3 mb-1 first:mt-0 text-ink break-words",
        6: "text-xs font-semibold uppercase tracking-wide mt-3 mb-1 first:mt-0 text-ink-secondary break-words",
      };
      if (level === 1) return <h2 className={chatClasses[1]}>{children}</h2>;
      if (level === 2) return <h3 className={chatClasses[2]}>{children}</h3>;
      if (level === 3) return <h4 className={chatClasses[3]}>{children}</h4>;
      if (level === 4) return <h5 className={chatClasses[4]}>{children}</h5>;
      if (level === 5) return <h6 className={chatClasses[5]}>{children}</h6>;
      return <h6 className={chatClasses[6]}>{children}</h6>;
    }

    const noteClasses: Record<1 | 2 | 3 | 4 | 5 | 6, string> = {
      1: "text-base font-semibold text-ink mt-3 mb-1.5 first:mt-0",
      2: "text-[15px] font-semibold text-ink mt-2.5 mb-1 first:mt-0",
      3: "text-sm font-semibold text-ink mt-2 mb-1 first:mt-0",
      4: "text-[13px] font-semibold text-ink leading-snug mt-1.5 first:mt-0",
      5: "text-xs font-semibold text-ink leading-snug mt-1.5 first:mt-0",
      6: "text-xs font-semibold uppercase tracking-wide text-gray-500 leading-snug mt-1.5 first:mt-0",
    };

    return <div className={cn("break-words", noteClasses[level])}>{children}</div>;
  };

  return {
    h1: ({ children }) => renderHeading(1, children),
    h2: ({ children }) => renderHeading(2, children),
    h3: ({ children }) => renderHeading(3, children),
    h4: ({ children }) => renderHeading(4, children),
    h5: ({ children }) => renderHeading(5, children),
    h6: ({ children }) => renderHeading(6, children),
    p: ({ children }) => (
      <p
        className={cn(
          textSize,
          textColor,
          "leading-relaxed break-words",
          isChat ? "mb-4 last:mb-0" : "mb-2.5 last:mb-0",
        )}
      >
        {children}
      </p>
    ),
    ul: ({ children, className }) => {
      const isTaskList = className?.includes("contains-task-list");
      return (
        <ul
          className={cn(
            textSize,
            textColor,
            "leading-relaxed marker:text-gray-400",
            isTaskList
              ? "list-none pl-0"
              : isChat
                ? "list-disc list-outside pl-5"
                : "list-disc pl-4",
            isChat ? "mb-4 space-y-1" : "mb-2.5 space-y-1",
          )}
        >
          {children}
        </ul>
      );
    },
    ol: ({ children }) => (
      <ol
        className={cn(
          textSize,
          textColor,
          "leading-relaxed marker:text-gray-400",
          isChat
            ? "list-decimal list-outside pl-5 mb-4 space-y-1"
            : "list-decimal pl-4 mb-2.5 space-y-1",
        )}
      >
        {children}
      </ol>
    ),
    li: ({ children, className }) => {
      const isTaskItem = className?.includes("task-list-item");
      return <li className={cn("break-words", isTaskItem && "list-none")}>{children}</li>;
    },
    input: ({ type, checked }) => {
      if (type === "checkbox") {
        return (
          <input
            type="checkbox"
            checked={Boolean(checked)}
            readOnly
            disabled
            aria-label={checked ? "Completed item" : "Incomplete item"}
            className="inline-block align-middle mr-2 -mt-0.5 h-3.5 w-3.5 rounded border-gray-300 accent-[#6750a4] opacity-100 cursor-default"
          />
        );
      }
      return null;
    },
    pre: ({ children }) => {
      const child = isValidElement<{ className?: string; children?: ReactNode }>(children)
        ? children
        : null;
      const className = child?.props?.className ?? "";
      const code = extractNodeText(child?.props?.children ?? children).replace(/\n$/, "");
      const match = /language-([^\s]+)/.exec(className);

      return <CodeBlock language={match?.[1] ?? ""} code={code} compact={!isChat} />;
    },
    code: ({ children }) => (
      <code
        className={cn(
          "rounded-md bg-surface text-ink font-mono tracking-tight break-words",
          isChat ? "px-1.5 py-0.5 text-sm" : "px-1 py-0.5 text-[11px]",
        )}
      >
        {children}
      </code>
    ),
    a: ({ href, children }) => {
      const safeHref = getSafeHref(href);
      if (!safeHref) {
        return <span className="text-ink-secondary">{children}</span>;
      }
      return (
        <a
          href={safeHref}
          target="_blank"
          rel="noopener noreferrer"
          className="text-purple-text hover:underline break-words"
        >
          {children}
        </a>
      );
    },
    img: ({ alt }) => {
      const trimmedAlt = alt?.trim();
      return (
        <span className="inline-flex items-center rounded bg-surface px-1.5 py-0.5 text-xs text-ink-faded">
          {trimmedAlt ? `[Image: ${trimmedAlt}]` : "[Image]"}
        </span>
      );
    },
    blockquote: ({ children }) => (
      <blockquote
        className={cn(
          "border-l-4 border-purple-200 pl-3 py-1 text-gray-600 italic bg-purple-50/40 rounded-r-lg",
          isChat ? "pl-4 my-4" : "my-2.5",
        )}
      >
        {children}
      </blockquote>
    ),
    table: ({ children }) => (
      <div
        tabIndex={0}
        role="region"
        aria-label="Data table"
        className={cn(
          "overflow-x-auto rounded-xl border border-gray-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-purple-text focus-visible:outline-offset-[-2px]",
          isChat ? "my-4" : "my-2.5",
        )}
      >
        <table
          className={cn(
            "min-w-full border-collapse text-left [&_tbody_tr:last-child_td]:border-b-0",
            isChat ? "text-sm" : "text-xs",
          )}
        >
          {children}
        </table>
      </div>
    ),
    thead: ({ children }) => (
      <thead className="bg-surface border-b border-gray-200">{children}</thead>
    ),
    th: ({ children }) => (
      <th className={cn("font-medium text-gray-600", isChat ? "px-4 py-3" : "px-2.5 py-1.5")}>
        {children}
      </th>
    ),
    td: ({ children }) => (
      <td className={cn("border-b border-gray-100", isChat ? "px-4 py-3" : "px-2.5 py-1.5")}>
        {children}
      </td>
    ),
    hr: () => <hr className={cn("border-gray-200", isChat ? "my-6" : "my-3")} />,
    strong: ({ children }) => <strong className="font-semibold text-ink">{children}</strong>,
    em: ({ children }) => <em className="italic">{children}</em>,
    del: ({ children }) => <del className="line-through text-ink-faded">{children}</del>,
  };
}

const VARIANT_COMPONENTS: Record<MarkdownVariant, Components> = {
  chat: buildComponents("chat"),
  note: buildComponents("note"),
};

export interface MarkdownRendererProps {
  content: string;
  variant?: MarkdownVariant;
  isStreaming?: boolean;
}

const MarkdownRenderer = memo(function MarkdownRenderer({
  content,
  variant = "chat",
  isStreaming = false,
}: MarkdownRendererProps) {
  const renderedContent = useMemo(
    () => (isStreaming ? stabilizeStreamingMarkdown(content) : content),
    [content, isStreaming],
  );

  const markdown = (
    <ReactMarkdown
      remarkPlugins={REMARK_PLUGINS}
      urlTransform={strictUrlTransform}
      components={VARIANT_COMPONENTS[variant]}
    >
      {renderedContent}
    </ReactMarkdown>
  );

  if (isStreaming) {
    return <div className="streaming-markdown min-w-0">{markdown}</div>;
  }

  return markdown;
});

export default MarkdownRenderer;
