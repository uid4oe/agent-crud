import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { formatNoteExcerpt, getSafeHref, stabilizeStreamingMarkdown } from "../../lib/markdown";
import { NoteExcerpt } from "../notes/NoteExcerpt";
import { NoteMarkdownPreview } from "../notes/NoteMarkdownPreview";
import MarkdownRenderer from "./MarkdownRenderer";

describe("MarkdownRenderer & NoteMarkdownPreview", () => {
  it("renders single-line fenced code blocks without a language as <pre><code> with Copy button", () => {
    const md = "```\nconst answer = 42;\n```";
    const html = renderToStaticMarkup(<MarkdownRenderer content={md} />);

    expect(html).toContain("<pre");
    expect(html).toContain("<code");
    expect(html).toContain("const answer = 42;");
    expect(html).toContain('aria-label="Copy code"');
  });

  it("supports special language identifiers like c++ and c#", () => {
    const md = "```c++\nint main() { return 0; }\n```";
    const html = renderToStaticMarkup(<MarkdownRenderer content={md} />);

    expect(html).toContain(">c++<");
    expect(html).toContain("int main() { return 0; }");
  });

  it("sanitizes unsafe and empty link hrefs into plain <span> elements while allowing http/https/mailto", () => {
    expect(getSafeHref("https://example.com")).toBe("https://example.com/");
    expect(getSafeHref("http://example.com")).toBe("http://example.com/");
    expect(getSafeHref("https://example.com/docs?q=1")).toBe("https://example.com/docs?q=1");
    expect(getSafeHref("mailto:team@example.com")).toBe("mailto:team@example.com");
    expect(getSafeHref("javascript:alert(1)")).toBeNull();
    expect(getSafeHref("JAVASCRIPT:alert(1)")).toBeNull();
    expect(getSafeHref("vbscript:msgbox(1)")).toBeNull();
    expect(getSafeHref("java\tscript:alert(1)")).toBeNull();
    expect(getSafeHref("https://example.com/\u0000evil")).toBeNull();
    expect(getSafeHref("https://example.com/\u001fevil")).toBeNull();
    expect(getSafeHref("https://example.com/\u007fevil")).toBeNull();
    expect(getSafeHref("http:example.com")).toBeNull();
    expect(getSafeHref("https:example.com")).toBeNull();
    expect(getSafeHref("http:///example.com")).toBeNull();
    expect(getSafeHref("mailto:")).toBeNull();
    expect(getSafeHref("data:text/html,<script>alert(1)</script>")).toBeNull();
    expect(getSafeHref("")).toBeNull();

    const md = [
      "[Safe](https://example.com)",
      "[Mail](mailto:hi@example.com)",
      "[BadJs](javascript:alert(1))",
      "[UpperJs](JAVASCRIPT:alert(1))",
      "[BadVb](vbscript:msgbox(1))",
      "[TabJs](java\tscript:alert(1))",
      "[SchemefulRel](http:example.com)",
      "[Empty]()",
    ].join(" | ");
    const html = renderToStaticMarkup(<MarkdownRenderer content={md} />);

    expect(html).toContain('href="https://example.com/"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain('href="mailto:hi@example.com"');
    expect(html).not.toContain("javascript:");
    expect(html).not.toContain("JAVASCRIPT:");
    expect(html).not.toContain("vbscript:");
    expect(html).not.toContain('href="http:example.com"');
    expect(html).not.toContain('href=""');
    expect(html).toContain("<span");
    expect(html).toContain("BadJs");
    expect(html).toContain("UpperJs");
    expect(html).toContain("BadVb");
    expect(html).toContain("SchemefulRel");
    expect(html).toContain("Empty");
  });

  it("blocks raw HTML execution and third-party Markdown image fetches with calm accessible fallbacks", () => {
    const html = renderToStaticMarkup(
      <MarkdownRenderer
        content={[
          "<script>alert(1)</script>",
          '<img src="https://tracker.example/raw.png" onerror="alert(1)" />',
          "![Tracking pixel](https://tracker.example/x.png)",
          "![](https://tracker.example/blank.png)",
        ].join("\n\n")}
      />,
    );

    expect(html).not.toContain("<script");
    expect(html).not.toContain("<img");
    expect(html).not.toContain('onerror="');
    expect(html).not.toContain("tracker.example/x.png");
    expect(html).not.toContain("tracker.example/blank.png");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("[Image: Tracking pixel]");
    expect(html).toContain("[Image]");
    expect(html).toContain("text-ink-faded");
  });

  it("applies WCAG contrast, touch target sizing, and keyboard-scrollable region attributes", () => {
    const md = [
      "~~Deprecated text~~",
      "",
      "```ts",
      "const value = 42;",
      "```",
      "",
      "```",
      "plain code",
      "```",
      "",
      "| A | B |",
      "| - | - |",
      "| 1 | 2 |",
    ].join("\n");

    const html = renderToStaticMarkup(<MarkdownRenderer content={md} />);

    expect(html).toContain('<del class="line-through text-ink-faded">Deprecated text</del>');
    expect(html).not.toContain("text-gray-400");
    expect(html).toContain("min-h-[44px] min-w-[44px]");
    expect(html).toContain('tabindex="0"');
    expect(html).toContain('role="region" aria-label="ts code block"');
    expect(html).toContain('role="region" aria-label="Code block"');
    expect(html).toContain('role="region" aria-label="Data table"');
    expect(html).toContain("focus-visible:outline-purple-text");
  });

  it("completes in <100ms on pathological streaming URLs, deeply nested links, and large table rows", () => {
    const pathologicalUrl = `https://example.com/${"_".repeat(10_000)}a`;
    const urlStart = performance.now();
    const stabilizedUrl = stabilizeStreamingMarkdown(pathologicalUrl);
    expect(performance.now() - urlStart).toBeLessThan(100);
    expect(stabilizedUrl).toBe(pathologicalUrl);

    const deeplyNestedLinks = `${"[".repeat(500)}deep label${"](https://example.com)".repeat(500)}`;
    const linkStart = performance.now();
    const excerptLinks = formatNoteExcerpt(deeplyNestedLinks);
    expect(performance.now() - linkStart).toBeLessThan(100);
    expect(excerptLinks).toContain("deep label");

    const wideTableRows = [
      `| ${" ".repeat(10_000)}|`,
      `| cell${" ".repeat(10_000)}\\|`,
      `| --- | --- |${" ".repeat(10_000)}x`,
    ].join("\n");
    const tableStart = performance.now();
    const excerptTable = formatNoteExcerpt(wideTableRows);
    expect(performance.now() - tableStart).toBeLessThan(100);
    expect(excerptTable).toContain("cell");
    expect(excerptTable).toContain("|");
  });

  it("renders full GFM features in NoteMarkdownPreview and omits fade mask on short compact notes", () => {
    const gfmNote = [
      "#### Heading 4",
      "",
      "> A blockquote with ~~struck~~ and ***nested*** emphasis",
      "",
      "- [x] Shipped",
      "- [ ] Pending",
      "",
      "| Col A | Col B |",
      "| ----- | ----- |",
      "| 1     | 2     |",
      "",
      "---",
      "",
      "[Docs](https://example.com/docs)",
    ].join("\n");

    const fullHtml = renderToStaticMarkup(<NoteMarkdownPreview content={gfmNote} />);
    expect(fullHtml).toContain("Heading 4");
    expect(fullHtml).toContain("<blockquote");
    expect(fullHtml).toContain("<del");
    expect(fullHtml).toContain("<strong");
    expect(fullHtml).toContain("<em");
    expect(fullHtml).toContain('type="checkbox"');
    expect(fullHtml).toContain("<table");
    expect(fullHtml).toContain("<hr");
    expect(fullHtml).toContain('href="https://example.com/docs"');

    // GFM checklist items with inline formatting must stay normal block flow (not horizontal flex)
    const checklistHtml = renderToStaticMarkup(
      <MarkdownRenderer content="- [x] Ship **bold** and `code` cleanly" />,
    );
    expect(checklistHtml).toContain('type="checkbox"');
    expect(checklistHtml).toContain("<strong");
    expect(checklistHtml).toContain("<code");
    expect(checklistHtml).not.toMatch(/<li[^>]*flex/);

    // Short 1-line compact note must NOT wash out with bottom gradient fade mask
    const shortCompact = renderToStaticMarkup(
      <NoteExcerpt content="Quick *italic* note with snake_case_var." />,
    );
    expect(shortCompact).toContain("Quick italic note with snake_case_var.");
    expect(shortCompact).not.toContain("*italic*");
    expect(shortCompact).not.toContain("bg-gradient-to-t");

    // Asterisk bullets and checklists with inline emphasis convert bullets first without leaking '*'
    const asteriskList = renderToStaticMarkup(
      <NoteExcerpt content={"* Review *important* items\n* [x] Ship *v2* release"} />,
    );
    expect(asteriskList).toContain("• Review important items");
    expect(asteriskList).toContain("✓ Ship v2 release");
    expect(asteriskList).not.toContain("*");

    // Syntax-only compact note falls back cleanly to Empty note placeholder
    const syntaxOnlyCompact = renderToStaticMarkup(
      <NoteExcerpt content="![](https://example.com/img.png)" />,
    );
    expect(syntaxOnlyCompact).toContain("Empty note");
  });

  it("uses clean list-outside hanging indents on chat lists while preserving task lists", () => {
    const ulHtml = renderToStaticMarkup(
      <MarkdownRenderer content={"- First bullet\n- Second bullet"} />,
    );
    expect(ulHtml).toContain("list-disc list-outside pl-5");
    expect(ulHtml).not.toContain("list-inside");
    expect(ulHtml).not.toMatch(/<li[^>]*pl-1/);

    const olHtml = renderToStaticMarkup(
      <MarkdownRenderer content={"1. First step\n2. Second step"} />,
    );
    expect(olHtml).toContain("list-decimal list-outside pl-5");
    expect(olHtml).not.toContain("list-inside");
    expect(olHtml).not.toMatch(/<li[^>]*pl-1/);

    const taskHtml = renderToStaticMarkup(<MarkdownRenderer content={"- [x] Done\n- [ ] Todo"} />);
    expect(taskHtml).toContain("list-none pl-0");
    expect(taskHtml).toContain("accent-[#6750a4]");
    expect(taskHtml).toContain("opacity-100 cursor-default");

    const headingAndLinkHtml = renderToStaticMarkup(
      <MarkdownRenderer content={"## Overview\n\nSee [Guide](https://example.com)"} />,
    );
    expect(headingAndLinkHtml).toContain("font-semibold tracking-tight");
    expect(headingAndLinkHtml).toContain("text-purple-text");
  });

  it("shifts chat Markdown headings down by one semantic level so ChatPage keeps a single h1", () => {
    const html = renderToStaticMarkup(
      <MarkdownRenderer
        variant="chat"
        content={"# Main Heading\n\n## Section\n\n### Subsection\n\n#### Detail"}
      />,
    );

    expect(html).not.toContain("<h1");
    expect(html).toMatch(/<h2[^>]*>Main Heading<\/h2>/);
    expect(html).toMatch(/<h3[^>]*>Section<\/h3>/);
    expect(html).toMatch(/<h4[^>]*>Subsection<\/h4>/);
    expect(html).toMatch(/<h5[^>]*>Detail<\/h5>/);
  });
});

describe("stabilizeStreamingMarkdown & streaming MarkdownRenderer", () => {
  it("closes incomplete bold, trailing-space bold, italic, inline code, strikethrough, and nested emphasis", () => {
    expect(stabilizeStreamingMarkdown("**Sweden")).toBe("**Sweden**");
    const boldHtml = renderToStaticMarkup(<MarkdownRenderer content="**Sweden" isStreaming />);
    expect(boldHtml).toContain("<strong");
    expect(boldHtml).toContain("Sweden</strong>");
    expect(boldHtml).not.toContain("**");
    expect(boldHtml).toContain("streaming-markdown");

    // CommonMark requires closing delimiter BEFORE trailing whitespace
    expect(stabilizeStreamingMarkdown("**Sweden ")).toBe("**Sweden** ");
    const trailingSpaceHtml = renderToStaticMarkup(
      <MarkdownRenderer content="**Sweden " isStreaming />,
    );
    expect(trailingSpaceHtml).toContain("<strong");
    expect(trailingSpaceHtml).toContain("Sweden</strong>");
    expect(trailingSpaceHtml).not.toContain("**");

    expect(stabilizeStreamingMarkdown("Added **Book flight")).toBe("Added **Book flight**");
    const addedHtml = renderToStaticMarkup(
      <MarkdownRenderer content="Added **Book flight" isStreaming />,
    );
    expect(addedHtml).toContain("Added <strong");
    expect(addedHtml).toContain("Book flight</strong>");
    expect(addedHtml).not.toContain("**");

    expect(stabilizeStreamingMarkdown("*italic")).toBe("*italic*");
    expect(renderToStaticMarkup(<MarkdownRenderer content="*italic" isStreaming />)).toContain(
      "<em",
    );

    expect(stabilizeStreamingMarkdown("Use `code")).toBe("Use `code`");
    expect(renderToStaticMarkup(<MarkdownRenderer content="Use `code" isStreaming />)).toContain(
      "<code",
    );

    expect(stabilizeStreamingMarkdown("~~strike")).toBe("~~strike~~");
    expect(renderToStaticMarkup(<MarkdownRenderer content="~~strike" isStreaming />)).toContain(
      "<del",
    );

    expect(stabilizeStreamingMarkdown("**bold and *italic")).toBe("**bold and *italic***");
    const nestedHtml = renderToStaticMarkup(
      <MarkdownRenderer content="**bold and *italic" isStreaming />,
    );
    expect(nestedHtml).toContain("<strong");
    expect(nestedHtml).toContain("<em");
    expect(nestedHtml).not.toContain("*");

    // Partial closing tokens at EOF complete cleanly instead of doubling
    expect(stabilizeStreamingMarkdown("**Sweden*")).toBe("**Sweden**");
    expect(stabilizeStreamingMarkdown("~~strike~")).toBe("~~strike~~");

    // Intraword partial closer at EOF bypasses CommonMark rule-of-3 skip cleanly
    expect(stabilizeStreamingMarkdown("foo**bar*")).toBe("foo**bar**");
    const intrawordHtml = renderToStaticMarkup(
      <MarkdownRenderer content="foo**bar*" isStreaming />,
    );
    expect(intrawordHtml).toContain("foo<strong");
    expect(intrawordHtml).toContain("bar</strong>");
    expect(intrawordHtml).not.toContain("*");

    // Trailing odd escape backslash inside open emphasis never escapes closing delimiter
    expect(stabilizeStreamingMarkdown("**foo\\")).toBe("**foo**");
    expect(stabilizeStreamingMarkdown("**foo\\ ")).toBe("**foo** ");
    expect(stabilizeStreamingMarkdown("**\\")).toBe("");
    expect(stabilizeStreamingMarkdown("**foo\\\\")).toBe("**foo\\\\**");
    expect(stabilizeStreamingMarkdown("Path C:\\")).toBe("Path C:\\");
    const escapedTailHtml = renderToStaticMarkup(
      <MarkdownRenderer content={"**foo\\"} isStreaming />,
    );
    expect(escapedTailHtml).toContain("<strong");
    expect(escapedTailHtml).toContain("foo</strong>");
    expect(escapedTailHtml).not.toContain("*");
  });

  it("preserves snake_case identifiers and single approximation tildes without false formatting", () => {
    expect(stabilizeStreamingMarkdown("snake_case_identifier")).toBe("snake_case_identifier");
    expect(stabilizeStreamingMarkdown("snake_case_")).toBe("snake_case_");
    const snakeHtml = renderToStaticMarkup(
      <MarkdownRenderer content="Use snake_case_identifier here" isStreaming />,
    );
    expect(snakeHtml).toContain("snake_case_identifier");
    expect(snakeHtml).not.toContain("<em");

    expect(stabilizeStreamingMarkdown("Takes ~5 minutes")).toBe("Takes ~5 minutes");
    expect(
      renderToStaticMarkup(<MarkdownRenderer content="Takes ~5 minutes" isStreaming />),
    ).not.toContain("<del");
  });

  it("strips bare dangling EOF opening markers so raw punctuation never flashes", () => {
    expect(stabilizeStreamingMarkdown("Saved **")).toBe("Saved");
    expect(stabilizeStreamingMarkdown("Saved ** ")).toBe("Saved");
    expect(stabilizeStreamingMarkdown("Saved __")).toBe("Saved");
    expect(stabilizeStreamingMarkdown("Saved ~~")).toBe("Saved");
    expect(stabilizeStreamingMarkdown("Saved *")).toBe("Saved");
    expect(stabilizeStreamingMarkdown("Saved `")).toBe("Saved");
    expect(stabilizeStreamingMarkdown("Saved [")).toBe("Saved");
    expect(stabilizeStreamingMarkdown("**bold and *")).toBe("**bold and**");
    expect(stabilizeStreamingMarkdown("- **")).toBe("- ");
    expect(stabilizeStreamingMarkdown("- Level 1\n  - Level 2\n    - **")).toBe(
      "- Level 1\n  - Level 2\n    - ",
    );
    expect(stabilizeStreamingMarkdown("- Parent\n    - **")).toBe("- Parent\n    - ");
  });

  it("stabilizes incomplete Markdown links while preserving completed links", () => {
    expect(stabilizeStreamingMarkdown("See [docs](https://ex")).toBe("See docs");
    expect(stabilizeStreamingMarkdown("See [docs")).toBe("See docs");

    const incompleteLinkHtml = renderToStaticMarkup(
      <MarkdownRenderer content="See [docs](https://ex" isStreaming />,
    );
    expect(incompleteLinkHtml).toContain("See docs");
    expect(incompleteLinkHtml).not.toContain("[docs]");
    expect(incompleteLinkHtml).not.toContain("<a ");

    // Nested incomplete linked images unwind outer unclosed brackets cleanly
    expect(stabilizeStreamingMarkdown("[![logo](https://ex")).toBe("logo");
    const nestedLinkHtml = renderToStaticMarkup(
      <MarkdownRenderer content="[![logo](https://ex" isStreaming />,
    );
    expect(nestedLinkHtml).toContain(">logo</p>");
    expect(nestedLinkHtml).not.toContain("[logo");

    const completeLink = "See [docs](https://example.com/_guide)";
    expect(stabilizeStreamingMarkdown(completeLink)).toBe(completeLink);
    const completeLinkHtml = renderToStaticMarkup(
      <MarkdownRenderer content={completeLink} isStreaming />,
    );
    expect(completeLinkHtml).toContain('href="https://example.com/_guide"');
    expect(completeLinkHtml).toContain(">docs</a>");
  });

  it("closes incomplete fenced code blocks cleanly and never rewrites delimiters inside them", () => {
    const incompleteCode = "```ts\nconst x = 1\n// **not bold";
    expect(stabilizeStreamingMarkdown(incompleteCode)).toBe(
      "```ts\nconst x = 1\n// **not bold\n```",
    );

    const codeHtml = renderToStaticMarkup(
      <MarkdownRenderer content={incompleteCode} isStreaming />,
    );
    expect(codeHtml).toContain('data-code-block=""');
    expect(codeHtml).toContain("<pre");
    expect(codeHtml).toContain("<code");
    expect(codeHtml).toContain("const x = 1");
    expect(codeHtml).toContain("// **not bold");
    expect(codeHtml).not.toContain("```");
    expect(codeHtml).not.toContain("<strong");

    // Partial closing fence completes cleanly without leaking backticks inside code
    expect(stabilizeStreamingMarkdown("```ts\nconst x = 1\n``")).toBe("```ts\nconst x = 1\n```");

    // Matching tilde fences close with matching tildes
    expect(stabilizeStreamingMarkdown("~~~py\nvalue = **raw")).toBe("~~~py\nvalue = **raw\n~~~");
  });

  it("renders completed messages unmodified when isStreaming is false or omitted", () => {
    const html = renderToStaticMarkup(<MarkdownRenderer content="Literal **unclosed" />);
    expect(html).toContain("Literal **unclosed");
    expect(html).not.toContain("<strong");
    expect(html).not.toContain("streaming-markdown");

    const explicitFalse = renderToStaticMarkup(
      <MarkdownRenderer content="Literal **unclosed" isStreaming={false} />,
    );
    expect(explicitFalse).toContain("Literal **unclosed");
    expect(explicitFalse).not.toContain("<strong");
    expect(explicitFalse).not.toContain("streaming-markdown");
  });

  it("handles pathological unclosed bracket and paren runs in linear time (<100ms)", () => {
    const manyBrackets = `${"[".repeat(50_000)}[x](https://example.com)`;
    const manyUnclosedLinks = "[a](".repeat(25_000);

    const start = performance.now();
    const stabilizedBrackets = stabilizeStreamingMarkdown(manyBrackets);
    const strippedBrackets = formatNoteExcerpt(manyBrackets);
    const stabilizedParens = stabilizeStreamingMarkdown(manyUnclosedLinks);
    const strippedParens = formatNoteExcerpt(manyUnclosedLinks);
    const elapsedMs = performance.now() - start;

    expect(stabilizedBrackets).toContain("[x](https://example.com)");
    expect(strippedBrackets).toContain("x");
    expect(stabilizedParens.length).toBeGreaterThan(0);
    expect(strippedParens.length).toBeGreaterThan(0);
    expect(elapsedMs).toBeLessThan(100);
  });
});
