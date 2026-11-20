import { defineConfig, globalIgnores } from "eslint/config";
import eslint from "@eslint/js";
import next from "@next/eslint-plugin-next";
import jsxA11y from "eslint-plugin-jsx-a11y";
import react from "eslint-plugin-react";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";

const eslintConfig = defineConfig([
  globalIgnores([
    ".next/**",
    "dist/**",
    "out/**",
    "build/**",
    "output/**",
    ".site-package-*/**",
    ".wrangler/tmp/**",
    ".wrangler-upload-fixed/**",
    "next-env.d.ts",
  ]),
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  react.configs.flat.recommended,
  react.configs.flat["jsx-runtime"],
  reactHooks.configs.flat["recommended-latest"],
  jsxA11y.flatConfigs.recommended,
  next.configs["core-web-vitals"],
  {
    languageOptions: {
      globals: {
        ...globals.browser,
        ...globals.node,
        ...globals.serviceworker,
      },
    },
    settings: {
      react: {
        version: "detect",
      },
    },
    rules: {
      // داده‌های ERP از API و مرورگر همگام می‌شوند؛ این افکت‌ها عمداً state را پس از دریافت داده به‌روزرسانی می‌کنند.
      "react-hooks/set-state-in-effect": "off",
      // React Compiler در این پروژه فعال نیست و این قانون برای memoهای دستی فعلی اخطار کاذب می‌دهد.
      "react-hooks/preserve-manual-memoization": "off",
      // Project convention: a leading underscore marks an intentionally unused binding; rest siblings exist only to omit keys.
      "@typescript-eslint/no-unused-vars": ["error", {
        argsIgnorePattern: "^_",
        varsIgnorePattern: "^_",
        caughtErrorsIgnorePattern: "^_",
        destructuredArrayIgnorePattern: "^_",
        ignoreRestSiblings: true,
      }],
    },
  },
  {
    // These project components render a native <input>; nesting them inside <label> labels the control.
    rules: {
      "jsx-a11y/label-has-associated-control": ["error", {
        controlComponents: ["NumericInput", "IntegerInput", "Time24Picker", "DatePicker", "JalaliDatePicker", "PersonnelIban"],
        depth: 4,
      }],
    },
  },
  {
    // Test harnesses and helpers are never shipped; they intentionally use loose fixture typing and
    // simulate hook/ref/global behavior that the application rules would flag.
    files: ["tests/fixtures/**", "tests/helpers/**"],
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
      "react/prop-types": "off",
      "react-hooks/refs": "off",
      "react-hooks/immutability": "off",
      "react-hooks/globals": "off",
      "react-hooks/purity": "off",
    },
  },
]);

export default eslintConfig;
