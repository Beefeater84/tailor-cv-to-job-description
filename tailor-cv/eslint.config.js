import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["node_modules/", "dist/"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    // Browser scripts of the groups page: tsc checks them (checkJs) and knows the browser globals.
    files: ["src/ui/public/**/*.js"],
    rules: { "no-undef": "off" },
  },
);
