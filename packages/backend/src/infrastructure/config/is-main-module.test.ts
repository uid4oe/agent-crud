import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { isMainModule } from "./is-main-module.js";

describe("isMainModule", () => {
  it("returns true when entry matches the current module URL", () => {
    const thisFile = new URL(import.meta.url).pathname;
    expect(isMainModule(import.meta.url, thisFile)).toBe(true);
  });

  it("returns false when entry is undefined or points to a different file", () => {
    expect(isMainModule(import.meta.url, undefined)).toBe(false);
    expect(isMainModule(import.meta.url, "/nonexistent/other.js")).toBe(false);
    expect(isMainModule(pathToFileURL("/tmp/a.js").href, "/tmp/b.js")).toBe(false);
  });
});
