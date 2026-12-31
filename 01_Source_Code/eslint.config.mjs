import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  { settings: { next: { rootDir: "Frontend" } } },
  globalIgnores([
    "**/.next/**",
    "out/**",
    "build/**",
    "**/next-env.d.ts",
    "Other_Files/map/_tools/**",
    ".gitnexus/**",
    ".claude/**",
  ]),
]);

export default eslintConfig;
