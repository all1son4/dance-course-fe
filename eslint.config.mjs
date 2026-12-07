if (typeof globalThis.structuredClone !== "function") {
  globalThis.structuredClone = (value) => JSON.parse(JSON.stringify(value));
}

if (typeof AbortSignal !== "undefined" && !AbortSignal.prototype.throwIfAborted) {
  AbortSignal.prototype.throwIfAborted = function throwIfAborted() {
    if (!this.aborted) {
      return;
    }

    throw this.reason ?? new Error("Operation aborted");
  };
}

import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import unusedImports from "eslint-plugin-unused-imports";
import simpleImportSort from "eslint-plugin-simple-import-sort";

export default defineConfig([
  ...nextVitals,
  ...nextTs,

  {
    files: ["**/*.{js,jsx,ts,tsx}"],
    plugins: {
      "unused-imports": unusedImports,
      "simple-import-sort": simpleImportSort,
    },
    rules: {
      "no-console": ["warn", { allow: ["warn", "error"] }],

      "unused-imports/no-unused-imports": "error",
      "unused-imports/no-unused-vars": [
        "warn",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          ignoreRestSiblings: true,
        },
      ],

      // Nothing takes the focus by itself (owner, 2026-12-07): a field lit up on
      // arrival is a surprise. Windows open with the focus on the window; see
      // tests/unit/no-focus-on-open.test.ts.
      "jsx-a11y/no-autofocus": ["error", { ignoreNonDOM: false }],

      "simple-import-sort/imports": "error",
      "simple-import-sort/exports": "error",
      "react-hooks/set-state-in-effect": "off",
    },
  },
  globalIgnores([
    ".claude/**",
    ".next/**",
    "out/**",
    "build/**",
    "dist/**",
    "coverage/**",
    "next-env.d.ts",
    ".lintstagedrc.*",
    ".prettierrc.*",
    "*.config.*",
    "**/*.config.*",
  ]),
]);
