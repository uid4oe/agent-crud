import colors from "tailwindcss/colors";
import tailwindcssAnimate from "tailwindcss-animate";

/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}", "!./src/**/*.test.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: [
          "ui-sans-serif",
          "system-ui",
          "-apple-system",
          "BlinkMacSystemFont",
          '"Segoe UI"',
          "Roboto",
          "sans-serif",
        ],
      },
      colors: {
        surface: {
          DEFAULT: "var(--surface)",
          hover: "var(--surface-hover)",
          code: "var(--surface-code)",
        },
        purple: {
          ...colors.purple,
          DEFAULT: "rgb(var(--purple-rgb) / <alpha-value>)",
          foreground: "var(--purple-foreground)",
          hover: "var(--purple-hover)",
          text: "rgb(var(--purple-text-rgb) / <alpha-value>)",
        },
        "sidebar-active": {
          DEFAULT: "var(--sidebar-active)",
          foreground: "var(--sidebar-active-foreground)",
        },
        ink: {
          DEFAULT: "var(--ink)",
          secondary: "var(--ink-secondary)",
          faded: "var(--ink-faded)",
          hover: "var(--ink-hover)",
        },
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
      },
    },
  },
  plugins: [tailwindcssAnimate],
};
