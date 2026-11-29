# Card pictures

The story card and art style card pictures are PNG files drawn by `scripts/render_story_pictures.py` with the repository renderer. The script needs no model and no network, and its output is identical on every run. To redraw them, run the command in the script's docstring from the repository root and commit the changed files.

Names are `story-<story>-<style>.png` and `style-<style>.png`, each with an `@2x` file. `index.ts` returns them by story and art style, and an art style without a picture uses the pixel set.
