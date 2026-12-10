import { describe, expect, it } from "vitest";
import { safeArchiveSegment } from "../../lib/google-drive/archive-name";

describe("safeArchiveSegment", () => {
  it("removes path separators and control characters", () => {
    expect(safeArchiveSegment("../../evil.txt")).toBe(".._.._evil.txt");
    expect(safeArchiveSegment("a\\b\u0000c")).toBe("a_b_c");
  });

  it("replaces names that mean a directory", () => {
    for (const name of ["", ".", ".."]) expect(safeArchiveSegment(name)).toBe("_");
  });

  it("keeps ordinary names, including Turkish ones and dotfiles", () => {
    for (const name of ["Rapor 2026 (son).pdf", "şğüİ.txt", ".gitignore", "..."]) {
      expect(safeArchiveSegment(name)).toBe(name);
    }
  });
});
