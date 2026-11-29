// Card pictures drawn by scripts/render_story_pictures.py. Each picture has a 1x file (200x150)
// and a 2x file (400x300) next to it.
const files = import.meta.glob<string>("./*.png", { eager: true, query: "?url", import: "default" });

const FALLBACK_STYLE = "pixel";
const STORY_IDS = ["just_three", "what_if", "its_like"] as const;

function url(name: string, suffix = ""): string | null {
  return files[`./${name}${suffix}.png`] ?? null;
}

function srcSet(name: string): string | null {
  const one = url(name);
  const two = url(name, "@2x");
  return one && two ? `${one} 1x, ${two} 2x` : null;
}

function storyName(storyId: string, artStyleId: string | null | undefined): string | null {
  if (!STORY_IDS.some((id) => id === storyId)) return null;
  const styled = `story-${storyId}-${artStyleId ?? ""}`;
  return url(styled) ? styled : `story-${storyId}-${FALLBACK_STYLE}`;
}

/** Story card picture in the chosen art style. Styles without a picture use the pixel set. */
export function storyPicture(storyId: string, artStyleId: string | null | undefined): string | null {
  const name = storyName(storyId, artStyleId);
  return name ? url(name) : null;
}

/** `srcset` value (1x and 2x) for the same picture as `storyPicture`. */
export function storyPictureSrcSet(storyId: string, artStyleId: string | null | undefined): string | null {
  const name = storyName(storyId, artStyleId);
  return name ? srcSet(name) : null;
}

/** Art style card picture, or null when the style has none. */
export function stylePicture(artStyleId: string): string | null {
  return url(`style-${artStyleId}`);
}

/** `srcset` value (1x and 2x) for the same picture as `stylePicture`. */
export function stylePictureSrcSet(artStyleId: string): string | null {
  return srcSet(`style-${artStyleId}`);
}
