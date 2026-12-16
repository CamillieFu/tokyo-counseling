// Dependency rules for the modular monolith (05 §6, ADR 0001), shared by both ESLint configs.
// Parent-relative imports are banned so every cross-module dependency is checkable by its `@/` path.

const TEST_FILES = ["**/*.test.ts", "**/*.test.tsx", "**/*.int.test.ts"];
const relative = "\\./";

/** Builds a no-restricted-imports rule that allows only specifiers matching `allowed`. */
function allowOnly(allowed, message) {
  return [
    "error",
    {
      patterns: [
        { regex: `^(?!(?:${allowed.join("|")}))`, message },
        {
          group: ["../*", "../**"],
          message: "Use the @/ alias for imports outside this folder, so module boundaries stay checkable.",
        },
      ],
    },
  ];
}

/**
 * An allow-list boundary for one area: source files get exactly `allowed`; the area's tests get the
 * same list plus vitest, so tests still respect the boundary but can use the test framework.
 */
function allowList({ name, dir, ignores = [], allowed, message }) {
  const files = [`${dir}/**/*.{ts,tsx}`];
  return [
    {
      name: `hidamari/boundaries/${name}`,
      files,
      ignores: [...ignores, ...TEST_FILES],
      rules: { "no-restricted-imports": allowOnly(allowed, message) },
    },
    {
      name: `hidamari/boundaries/${name}-tests`,
      files: TEST_FILES.map((glob) => `${dir}/${glob}`),
      ignores,
      rules: { "no-restricted-imports": allowOnly([...allowed, "vitest$"], message) },
    },
  ];
}

/** A deny-list boundary: everything is allowed except `forbidden` (and parent-relative imports, if asked). */
function denyList({ name, files, forbidden, message, banParentImports = false }) {
  const patterns = [{ regex: forbidden, message }];
  if (banParentImports) {
    patterns.push({ group: ["../*", "../**"], message: "Use the @/ alias for imports outside this folder." });
  }
  return {
    name: `hidamari/boundaries/${name}`,
    files,
    rules: { "no-restricted-imports": ["error", { patterns }] },
  };
}

/** @type {import("eslint").Linter.Config[]} */
export const boundaries = [
  ...allowList({
    name: "core",
    dir: "src/core",
    ignores: ["src/core/safety/**"],
    allowed: ["zod$", "@/core/", relative],
    message: "src/core is pure: it may import only zod and other core modules (no I/O, no Node, no Next.js).",
  }),
  ...allowList({
    name: "core-safety",
    dir: "src/core/safety",
    allowed: ["zod$", "@/core/safety/", relative],
    message: "src/core/safety is a leaf: it may import only zod and itself.",
  }),
  ...allowList({
    name: "principles",
    dir: "src/principles",
    allowed: ["zod$", "@/core/", "@/principles/", relative],
    message:
      "src/principles builds prompts from data: it may import only core and other principles (no I/O, no SDK).",
  }),
  ...allowList({
    name: "content",
    dir: "src/content",
    allowed: ["zod$", "@/core/", "@/content/", relative],
    message: "src/content is reviewed data: it may import only core (for its schemas) and other content.",
  }),
  ...allowList({
    name: "ports",
    dir: "src/ports",
    allowed: ["zod$", "@/core/", "@/ports/", relative],
    message: "src/ports declares interfaces: it may import only core and other ports.",
  }),
  ...allowList({
    name: "application",
    dir: "src/application",
    allowed: ["zod$", "@/core/", "@/ports/", "@/application/", relative],
    message: "src/application orchestrates core through ports: no adapters, vendors, Node or Next.js.",
  }),
  ...allowList({
    name: "ui",
    dir: "src/ui",
    allowed: ["react$", "react/", "react-dom", "next/", "@/core/contracts/", "@/i18n/", "@/ui/", relative],
    message:
      "UI runs in the browser: only React, Next.js, shared contracts, i18n and other UI (never node:crypto, adapters or the composition root).",
  }),
  denyList({
    name: "adapters",
    files: ["src/adapters/**/*.{ts,tsx}"],
    forbidden: "^(?:@/application/|@/composition/|@/ui/|next(?:/|$)|react(?:-dom)?(?:/|$))",
    message: "Adapters implement ports; they never import use cases, the composition root, UI or Next.js.",
    banParentImports: true,
  }),
  denyList({
    name: "app",
    files: ["app/**/*.{ts,tsx}"],
    forbidden: "^@/(?:adapters|ports)/",
    message: "Routes call use cases; adapters are wired only in src/composition.",
  }),
  denyList({
    name: "middleware",
    files: ["middleware.ts"],
    forbidden: "^@/(?:composition|adapters|application)/",
    message: "Middleware runs on the edge runtime: it must not load the composition root or adapters.",
  }),
];
