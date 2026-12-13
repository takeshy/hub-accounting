import { expect, it } from "vitest";
import { chapters } from "./chapters";

it("provides the same illustrated topics in both languages", () => {
  const { en, ja } = chapters;
  expect(en).toHaveLength(15);
  expect(ja.map(c => c.image.split("/").pop())).toEqual(en.map(c => c.image.split("/").pop()));
  for (const chapter of [...en, ...ja]) {
    expect(chapter.image).toBeTruthy();
    expect(chapter.title).toBeTruthy();
    expect(chapter.text).toBeTruthy();
  }
});
