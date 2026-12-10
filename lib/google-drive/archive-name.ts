/**
 * Makes a Drive name safe as ONE path segment inside a ZIP. Drive names may contain
 * slashes or be "..", which a weak unzip tool would follow outside the target folder.
 */
export function safeArchiveSegment(name: string): string {
  const cleaned = name.replace(/[/\\\u0000-\u001f\u007f]/g, "_");
  return /^\.{0,2}$/.test(cleaned) ? "_" : cleaned;
}
