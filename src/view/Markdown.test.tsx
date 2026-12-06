import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { Markdown, MarkdownPreview } from "./Markdown";

const openLink = () => {
  throw new Error("Rendering Markdown should not open links.");
};

test("renders conversation Markdown with tables, user line breaks, and literal code", () => {
  const text = "# Heading\n\n**Bold**\nNext line\n\n| A | B |\n| - | - |\n| 1 | 2 |\n\n```sh\necho '*literal*'\n```";
  const html = renderToStaticMarkup(<Markdown text={text} lineBreaks openLink={openLink} />);
  expect(html).toContain("<h1>Heading</h1>");
  expect(html).toContain("<strong>Bold</strong><br/>\nNext line");
  expect(html).toContain("<table>");
  expect(html).toContain("echo &#x27;*literal*&#x27;");
});

test("renders safe links without activating raw HTML, unsafe URLs, or remote images", () => {
  const text = "[Docs](https://example.com/docs) [Unsafe](javascript:alert(1)) " +
    "[![Screenshot](https://example.com/image.png)](https://example.com/full) <img src=x onerror=alert(1)>";
  const html = renderToStaticMarkup(<Markdown text={text} openLink={openLink} />);
  expect(html).toContain('<a href="https://example.com/docs">Docs</a>');
  expect(html).toContain('<a href="https://example.com/full">Screenshot</a>');
  expect(html).not.toContain('href="javascript:');
  expect(html).not.toContain("<img");
  expect(html).toContain("&lt;img");
});

test("renders preview formatting without embedding links or block elements in chat controls", () => {
  const html = renderToStaticMarkup(<MarkdownPreview text="# **Title** and [link](https://example.com)" />);
  expect(html).toBe("<strong>Title</strong> and link");
});
