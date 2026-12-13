import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      // Slides are rasterised from the DOM by html-to-image, which needs plain
      // <img> elements; next/image would also resize user screenshots.
      "@next/next/no-img-element": "off",
      // `const { removed: _removed, ...rest } = object` is how keys are dropped here.
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_", ignoreRestSiblings: true },
      ],
    },
  },
  {
    // Browser tests build loosely-typed project fixtures on purpose.
    files: ["tests/**/*.e2e.ts"],
    rules: { "@typescript-eslint/no-explicit-any": "off" },
  },
  {
    files: ["*.config.{js,mjs,ts}"],
    rules: { "import/no-anonymous-default-export": "off" },
  },
  globalIgnores([".next/**", "out/**", ".e2e/**", "next-env.d.ts", "tests/harness/**", "e2e-army/**"]),
]);
