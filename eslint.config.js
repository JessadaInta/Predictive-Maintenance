import js from "@eslint/js";
import globals from "globals";

export default [
  { ignores: ["node_modules/", "docs/"] },
  js.configs.recommended,
  {
    files: ["public/**/*.js"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      globals: { ...globals.browser }
    },
    rules: {
      "no-unused-vars": "warn",
      // โค้ดตั้งใจใช้ catch {} ว่างตอนอ่าน localStorage
      "no-empty": ["error", { allowEmptyCatch: true }]
    }
  }
];
