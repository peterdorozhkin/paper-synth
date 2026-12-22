import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Self-hosted third-party bundles (OpenCV.js, Tesseract.js) are not our code.
    "public/vendor/**",
    "public/tessdata/**",
  ]),
  {
    rules: {
      // The studio keeps live engine/scanner values in refs and kicks off async
      // browser APIs from effects; the new compiler lint rules are too strict for it.
      "react-hooks/refs": "off",
      "react-hooks/set-state-in-effect": "off",
    },
  },
]);

export default eslintConfig;
