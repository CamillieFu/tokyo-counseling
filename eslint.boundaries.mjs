// Dependency rules for the modular monolith (05 §6, ADR 0001), shared by both ESLint configs.
// Parent-relative imports are banned so every cross-module dependency is checkable by its `@/` path.

/** Builds a no-restricted-imports rule that allows only specifiers matching `allowed`. */
function allowOnly(allowed, message) {
  return [
    "error",
    {
      patterns: [
        {
          regex: `^(?!(?:${allowed.join("|")}))`,
          message,
        },
        {
          group: ["../*", "../**"],
          message: "Use the @/ alias for imports outside this folder, so module boundaries stay checkable.",
        },
      ],
    },
  ];
}

const relative = "\\./";

/** @type {import("eslint").Linter.Config[]} */
export const boundaries = [
  {
    name: "hidamari/boundaries/core",
    files: ["src/core/**/*.{ts,tsx}"],
    ignores: ["src/core/safety/**"],
    rules: {
      "no-restricted-imports": allowOnly(
        ["zod$", "@/core/", relative],
        "src/core is pure: it may import only zod and other core modules (no I/O, no Node, no Next.js).",
      ),
    },
  },
  {
    name: "hidamari/boundaries/core-safety",
    files: ["src/core/safety/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": allowOnly(
        ["zod$", "@/core/safety/", relative],
        "src/core/safety is a leaf: it may import only zod and itself.",
      ),
    },
  },
  {
    name: "hidamari/boundaries/ports",
    files: ["src/ports/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": allowOnly(
        ["zod$", "@/core/", "@/ports/", relative],
        "src/ports declares interfaces: it may import only core and other ports.",
      ),
    },
  },
  {
    name: "hidamari/boundaries/application",
    files: ["src/application/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": allowOnly(
        ["zod$", "@/core/", "@/ports/", "@/application/", relative],
        "src/application orchestrates core through ports: no adapters, vendors, Node or Next.js.",
      ),
    },
  },
  {
    name: "hidamari/boundaries/adapters",
    files: ["src/adapters/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: "^(?:@/application/|@/composition/|@/ui/|next(?:/|$)|react(?:-dom)?(?:/|$))",
              message:
                "Adapters implement ports; they never import use cases, the composition root, UI or Next.js.",
            },
            { group: ["../*", "../**"], message: "Use the @/ alias for imports outside this folder." },
          ],
        },
      ],
    },
  },
  {
    name: "hidamari/boundaries/ui",
    files: ["src/ui/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": allowOnly(
        ["react$", "react/", "react-dom", "next/", "@/core/contracts/", "@/i18n/", "@/ui/", relative],
        "UI runs in the browser: only React, Next.js, shared contracts, i18n and other UI (never node:crypto, adapters or the composition root).",
      ),
    },
  },
  {
    name: "hidamari/boundaries/app",
    files: ["app/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: "^@/(?:adapters|ports)/",
              message: "Routes call use cases; adapters are wired only in src/composition.",
            },
          ],
        },
      ],
    },
  },
  {
    name: "hidamari/boundaries/middleware",
    files: ["middleware.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: "^@/(?:composition|adapters|application)/",
              message:
                "Middleware runs on the edge runtime: it must not load the composition root or adapters.",
            },
          ],
        },
      ],
    },
  },
];
