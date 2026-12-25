import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("./index.css", import.meta.url), "utf-8");

describe("index.css design and motion invariants", () => {
  it("zeros animation and transition delays under prefers-reduced-motion: reduce", () => {
    const match = /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{([\s\S]*)\}\s*$/.exec(css);
    expect(match).not.toBeNull();
    const block = match![1];
    expect(block).toContain("animation-delay: 0ms !important;");
    expect(block).toContain("transition-delay: 0ms !important;");
    expect(block).toContain("animation-duration: 0.01ms !important;");
    expect(block).toContain("transition-duration: 0.01ms !important;");
  });

  it("uses backwards fill-mode on .animate-card-in so drag opacity and stacking contexts stay clean", () => {
    const match = /\.animate-card-in\s*\{([^}]*)\}/.exec(css);
    expect(match).not.toBeNull();
    expect(match![1]).toContain("animation: card-in 0.32s ease-out backwards;");
    expect(match![1]).not.toContain("both");
  });

  it("declares [data-entity-highlight='true'] after .animate-card-in and preserves card-in in the combined animation list", () => {
    const cardInIdx = css.indexOf(".animate-card-in {");
    const highlightIdx = css.indexOf('[data-entity-highlight="true"]');

    expect(cardInIdx).toBeGreaterThan(-1);
    expect(highlightIdx).toBeGreaterThan(cardInIdx);

    const baseHighlightBlock = /\n\[data-entity-highlight="true"\]\s*\{([^}]*)\}/.exec(css);
    expect(baseHighlightBlock).not.toBeNull();
    expect(baseHighlightBlock![1]).toContain("animation: entity-highlight 0.8s ease-out 0ms 2;");
    expect(baseHighlightBlock![1]).toContain("outline: 2px solid rgba(103, 80, 164, 0.8);");

    const combinedBlock = /\.animate-card-in\[data-entity-highlight="true"\]\s*\{([^}]*)\}/.exec(
      css,
    );
    expect(combinedBlock).not.toBeNull();
    expect(combinedBlock![1]).toContain("card-in 0.32s ease-out var(--card-delay, 0ms) backwards");
    expect(combinedBlock![1]).toContain("entity-highlight 0.8s ease-out 0ms 2");
  });

  it("floats .card-action-pill only on hover-capable sm+ pointers within the 0.875rem card gap", () => {
    const basePillBlock = /\n\.card-action-pill\s*\{([^}]*)\}/.exec(css);
    expect(basePillBlock).not.toBeNull();
    expect(basePillBlock![1]).toContain("gap: 0.125rem;");

    const coarsePillBlock =
      /@media\s*\(pointer:\s*coarse\)\s*\{\s*\.card-action-pill\s*\{([^}]*)\}/.exec(css);
    expect(coarsePillBlock).not.toBeNull();
    expect(coarsePillBlock![1]).toContain("gap: 0.25rem;");

    const hoverBlock =
      /@media\s*\(min-width:\s*640px\)\s*and\s*\(hover:\s*hover\)\s*\{\s*\.card-action-pill\s*\{([^}]*)\}/.exec(
        css,
      );
    expect(hoverBlock).not.toBeNull();
    const rules = hoverBlock![1];
    expect(rules).toContain("position: absolute;");
    expect(rules).toContain("top: -0.75rem;");
    expect(rules).not.toContain("-0.875rem");
    expect(css).not.toMatch(/@media\s*\(min-width:\s*640px\)\s*\{\s*\.card-action-pill/);

    const rowGridBlock = /\.kanban-row-grid\s*\{([^}]*)\}/.exec(css);
    expect(rowGridBlock).not.toBeNull();
    expect(rowGridBlock![1]).toContain("gap: 0.875rem;");
    expect(css).toContain("@media (hover: none)");
    expect(css).toContain("grid-column: 1 / -1;");
  });

  it("keeps darkened --ink-faded, full :focus-visible fallback, and Kanban container queries intact", () => {
    expect(css).toContain("--ink-faded: #5f6368;");
    expect(css).toContain("input:focus-visible");
    expect(css).toContain("textarea:focus-visible");
    expect(css).not.toContain("Inter,");
    expect(css).toContain(".kanban-container");
    expect(css).toContain(".kanban-cols-3");
    expect(css).toContain(".kanban-row-grid");
  });
});
