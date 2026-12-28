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
});
