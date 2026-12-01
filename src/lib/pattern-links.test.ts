import { describe, expect, test } from "vitest";

import { embedUrl, linkSite, linkUrl } from "./pattern-links";

describe("embedUrl", () => {
  test.for([
    ["a YouTube video", "https://www.youtube.com/watch?v=dQw4w9WgXcQ"],
    [
      "a video in a playlist",
      "https://youtube.com/watch?list=PL1&v=dQw4w9WgXcQ",
    ],
    ["a shared short link", "https://youtu.be/dQw4w9WgXcQ"],
    [
      "a link from the mobile site",
      "https://m.youtube.com/watch?v=dQw4w9WgXcQ",
    ],
    ["a Short", "https://www.youtube.com/shorts/dQw4w9WgXcQ"],
  ])("plays %s without tracking cookies", ([, url]) => {
    expect(embedUrl(url)).toBe(
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
    );
  });

  test.for([
    ["seconds", "https://youtu.be/dQw4w9WgXcQ?t=95"],
    ["seconds with a unit", "https://youtu.be/dQw4w9WgXcQ?t=95s"],
    [
      "minutes and seconds",
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1m35s",
    ],
  ])(
    "starts where a link shared at a moment points, given in %s",
    ([, url]) => {
      expect(embedUrl(url)).toBe(
        "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?start=95",
      );
    },
  );

  test.for([
    ["a blog", "https://example.com/watch?v=dQw4w9WgXcQ"],
    ["a YouTube channel", "https://www.youtube.com/@crochetbunny"],
    ["a video id that isn't one", "https://youtu.be/not-an-id"],
    [
      "a look-alike site",
      "https://youtube.com.example.com/watch?v=dQw4w9WgXcQ",
    ],
  ])("can't play %s", ([, url]) => {
    expect(embedUrl(url)).toBeUndefined();
  });
});

describe("linkUrl", () => {
  test("keeps a web address as typed", () => {
    expect(linkUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toBe(
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    );
  });

  test("reads an address typed without https://, as phones often share them", () => {
    expect(linkUrl("  example.com/bunny-pattern ")).toBe(
      "https://example.com/bunny-pattern",
    );
  });

  test.for([
    ["a script", "javascript:alert(1)"],
    ["an email address", "mailto:maker@example.com"],
    ["a file", "file:///C:/patterns/bunny.pdf"],
    ["a word that isn't an address", "bunny"],
    ["blank", "   "],
  ])("refuses %s", ([, input]) => {
    expect(linkUrl(input)).toBeUndefined();
  });
});

describe("linkSite", () => {
  test("names a link by its site, without www.", () => {
    expect(linkSite("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toBe(
      "youtube.com",
    );
    expect(linkSite("https://blog.example.com/bunny")).toBe("blog.example.com");
  });
});
