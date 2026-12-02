/**
 * İçe aktarma sonucunun panelde gösterilen metni. Saf fonksiyon: sayılar
 * birleşmenin gerçek sonucundan (`MergeStats`) gelir, dosyadaki kayıt sayısı
 * yalnız bağlam olarak söylenir. Aynı dosya ikinci kez içe aktarılınca
 * "yeni kayıt yok" denir.
 */
import type { ParsedImport } from "./legacy-export";
import { hasMergeChanges, type MergeStats } from "./merge";

type Translate = (key: string) => string;

function fill(template: string, values: Record<string, number>): string {
  return Object.entries(values).reduce((text, [key, value]) => text.split(`{${key}}`).join(String(value)), template);
}

export interface ImportSummary {
  title: string;
  details: string[];
}

/** Kesilen alan ve renk düzeltmesi varsa ek satırlar. */
function adjustmentLines(t: Translate, parsed: ParsedImport): string[] {
  return [
    ...(parsed.trimmed > 0 ? [fill(t("localData.importTrimmed"), { trimmed: parsed.trimmed })] : []),
    ...(parsed.recolored > 0 ? [fill(t("localData.importedLegacyRecolored"), { count: parsed.recolored })] : []),
  ];
}

export function summarizeImport(t: Translate, parsed: ParsedImport, stats: MergeStats): ImportSummary {
  const counts = {
    added: stats.added,
    updated: stats.updated,
    removed: stats.removed,
    skipped: parsed.skipped,
    labels: parsed.snapshot.labels.length,
    items: parsed.snapshot.items.length,
  };
  if (parsed.source === "snapshot") {
    return { title: fill(t("localData.imported"), counts), details: adjustmentLines(t, parsed) };
  }
  const changed = hasMergeChanges(stats);
  return {
    title: fill(t(changed ? "localData.importedLegacy" : "localData.importedLegacyUnchanged"), counts),
    details: [
      ...(changed ? [t("localData.importedLegacyHint")] : []),
      ...adjustmentLines(t, parsed),
      ...(parsed.snapshot.collections.length === 0 ? [t("localData.importedLegacyNoCollections")] : []),
    ],
  };
}
