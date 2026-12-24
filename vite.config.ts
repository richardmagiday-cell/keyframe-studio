import { defineConfig } from "vitest/config";

export default defineConfig({
  // Relative asset URLs so the build works under /keyframe-studio/ on GitHub Pages
  base: "./",
  test: {
    include: ["test/**/*.test.ts"],
  },
});
