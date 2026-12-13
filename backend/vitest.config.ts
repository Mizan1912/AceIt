import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    env: { STUDYOS_AUTO_SORT: "0" },
    fileParallelism: false,
    testTimeout: 20000,
    hookTimeout: 60000,
  },
});
