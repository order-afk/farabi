import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BookCover, type BookCoverSize } from "./BookCover";

const book = {
  materialId: "11111111-1111-4111-8111-111111111111",
  title: "Işığın Çocukları",
  author: "Sentetik Yazar",
  schoolName: "Farabi Anadolu Lisesi",
};
const render = (props: Partial<Parameters<typeof BookCover>[0]> = {}) =>
  renderToStaticMarkup(<BookCover {...book} {...props} />);

describe("BookCover without an image", () => {
  it.each<BookCoverSize>(["sm", "md", "lg"])(
    "shows title, author and school in size %s",
    (size) => {
      const html = render({ size });
      expect(html).toContain('data-has-image="false"');
      expect(html).toContain(">Işığın Çocukları<");
      expect(html).toContain(">Sentetik Yazar<");
      expect(html).toMatch(/data-testid="book-cover-school"[^>]*>Farabi Anadolu Lisesi</);
    },
  );

  it.each([undefined, null, "  "])("says FARABİ if the school is unknown (%j)", (schoolName) => {
    expect(render({ schoolName })).toMatch(/data-testid="book-cover-school"[^>]*>FARABİ</);
  });

  it("is drawn from plain shapes, the same each time", () => {
    const html = render();
    expect(render()).toBe(html);
    expect(html).toContain("<svg");
    expect(html).not.toMatch(/<filter|<image|<img|url\(|https?:|animate|gradient|blur/i);
  });

  it("also stands in for an image that is not there yet", () => {
    const html = render({ coverUrl: "/api/v1/materials/1/cover?v=1" });
    expect(html).toContain('data-has-image="false"');
    expect(html).toContain("Farabi Anadolu Lisesi");
  });

  it("renders compact xs thumbnail with the same palette and geometric SVG as lg, without micro-text", () => {
    const compactHtml = render({ size: "xs" });
    const detailHtml = render({ size: "lg" });
    expect(compactHtml).toContain('aria-hidden="true"');
    expect(compactHtml).toContain('data-cover-size="xs"');
    expect(compactHtml).toContain('data-has-image="false"');
    expect(compactHtml).toContain("w-10 h-[60px]");
    expect(compactHtml).toContain("shrink-0");
    expect(compactHtml).toContain("<svg");
    expect(compactHtml).not.toContain("Işığın Çocukları");
    expect(compactHtml).not.toContain("Sentetik Yazar");
    expect(compactHtml).not.toContain("book-cover-school");
    expect(compactHtml).not.toMatch(
      /<filter|<image|<img|url\(|https?:|animate|gradient|blur/i,
    );

    const patternOf = (markup: string) =>
      markup.match(/data-cover-pattern="([^"]+)"/)?.[1];
    const pathOf = (markup: string) => markup.match(/<path d="([^"]+)"/)?.[1];
    const primaryOf = (markup: string) =>
      markup.match(/background-color:([^;"]+)/)?.[1];

    expect(patternOf(compactHtml)).toBeTruthy();
    expect(patternOf(compactHtml)).toBe(patternOf(detailHtml));
    expect(pathOf(compactHtml)).toBe(pathOf(detailHtml));
    expect(primaryOf(compactHtml)).toBe(primaryOf(detailHtml));
  });
});
