export default [
  {
    files: ["src/**/*.{js,jsx}", "scripts/**/*.{js,jsx,mjs}", "tests/**/*.js"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    rules: {
      "no-debugger": "error",
      "no-dupe-args": "error",
      "no-dupe-keys": "error",
      "no-fallthrough": "error",
      "no-unsafe-finally": "error",
      "no-unreachable": "error",
    },
  },
];
