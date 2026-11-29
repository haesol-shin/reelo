import { describe, expect, it } from "vitest";
import { storyPicture, storyPictureSrcSet, stylePicture, stylePictureSrcSet } from "@/features/concept/pictures";

const STORIES = ["just_three", "what_if", "its_like"];
const STYLES = ["pixel", "flat", "cutout"];

describe("concept card pictures", () => {
  it("has a story picture for every story type and art style", () => {
    const urls = new Set<string>();
    for (const story of STORIES) {
      for (const style of STYLES) {
        const picture = storyPicture(story, style);
        expect(picture).toBeTruthy();
        expect(storyPictureSrcSet(story, style)).toContain("2x");
        urls.add(picture as string);
      }
    }
    expect(urls.size).toBe(STORIES.length * STYLES.length);
  });

  it("uses the pixel set for a style without a picture", () => {
    for (const style of ["unknown_style", null, undefined]) {
      expect(storyPicture("what_if", style)).toBe(storyPicture("what_if", "pixel"));
      expect(storyPictureSrcSet("what_if", style)).toBe(storyPictureSrcSet("what_if", "pixel"));
    }
  });

  it("returns null for an unknown story id", () => {
    expect(storyPicture("nope", "pixel")).toBeNull();
    expect(storyPictureSrcSet("nope", "pixel")).toBeNull();
  });

  it("has an art style picture for each style and none for an unknown one", () => {
    for (const style of STYLES) {
      expect(stylePicture(style)).toBeTruthy();
      expect(stylePictureSrcSet(style)).toContain("2x");
    }
    expect(stylePicture("unknown_style")).toBeNull();
  });
});
