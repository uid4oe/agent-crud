import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  base: process.env.VITE_BASE_PATH || "/",
  plugins: [react()],
  server: {
    port: 5173,
  },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: "vendor",
              priority: 40,
              test: /[\\/]node_modules[\\/](react|react-dom|scheduler|react-router|react-router-dom)[\\/]/,
            },
            {
              name: "query",
              priority: 30,
              test: /[\\/]node_modules[\\/](@tanstack[\\/](react-query|query-core)|@trpc)[\\/]/,
            },
            {
              name: "forms",
              priority: 25,
              test: /[\\/]node_modules[\\/](zod|react-hook-form|@hookform[\\/]resolvers)[\\/]/,
            },
            {
              name: "markdown",
              priority: 20,
              test: /[\\/]node_modules[\\/](react-markdown|remark-[^\\/]+|unified|micromark[^\\/]*|mdast[^\\/]*|hast[^\\/]*|unist[^\\/]*|vfile[^\\/]*|bail|ccount|character-entities[^\\/]*|comma-separated-tokens|decode-named-character-reference|devlop|escape-string-regexp|estree-util-is-identifier-name|html-url-attributes|is-plain-obj|longest-streak|markdown-table|property-information|space-separated-tokens|trim-lines|trough|zwitch)[\\/]/,
            },
            {
              name: "dnd",
              priority: 20,
              test: /[\\/]node_modules[\\/]@dnd-kit[\\/]/,
            },
            {
              name: "ui",
              priority: 15,
              test: /[\\/]node_modules[\\/](lucide-react|class-variance-authority|clsx|tailwind-merge)[\\/]/,
            },
          ],
        },
      },
    },
  },
});
