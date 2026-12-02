/**
 * Eski (Firebase'li) sürümün Hesap > "Export my data" dosyasını okur.
 *
 * Eski dosya `GET /api/user/export` çıktısıdır: `{ exportedAt, profile, taggedItems }`.
 * `profile` Firestore'daki `users/{uid}` belgesi (Drive belirteci ve ödeme kimlikleri
 * çıkarılmış), `taggedItems` ise `users/{uid}/taggedItems` alt koleksiyonu, belge
 * kimliği anahtar. Firestore `Timestamp` sınıfının `toJSON`'u yok; `JSON.stringify`
 * özel alanlarını yazar: `{ "_seconds": 1767225600, "_nanoseconds": 0 }`.
 *
 * Dönüşüm iki adımdır ve ikincisi yeni biçimle aynıdır:
 *   1. Eski dosyadan `schemaVersion: 1` nesnesi kurulur (yalnız etiket verisi).
 *   2. Bu nesne metne çevrilip `parseSnapshot`'tan geçer: uzunluk, sayı, anahtar
 *      ve prototip kirliliği sınırları dosyadan gelen yeni biçimle birebir aynıdır.
 *
 * Alınmayanlar: kimlik, e-posta, ad, fotoğraf, plan, faturalama, deneme, Drive
 * klasörü ve göç alanları. Koleksiyonlar (`users/{uid}/collections`) eski dışa
 * aktarmaya hiç yazılmadı, bu yüzden dosyada yoktur.
 */
import { isValidLabelColor } from "@/lib/constants/colors";
import { MAX_SNAPSHOT_CHARS, parseSnapshot, SNAPSHOT_APP_ID, SNAPSHOT_SCHEMA_VERSION, SnapshotError, type TagsSnapshot } from "./snapshot";

/** Eski arayüz rengi olmayan etikete bu rengi gösteriyordu (`loadDefinitions`). */
export const LEGACY_DEFAULT_LABEL_COLOR = "#2596be";

/**
 * Zamanı bilinmeyen kaydın birleştirme anahtarı (`updatedAt`): Unix sıfırı.
 *
 * Birleştirme kayıt başına "son yazan kazanır" çalışır. Eski kaydın ne zaman
 * değiştiği bilinmiyorsa ona bir tarih uydurmak (ör. `profile.updatedAt` ya da
 * `exportedAt`) yeni sürümde o kayıt üzerinde yapılmış daha yeni bir düzenlemeyi
 * ya da silmeyi geçebilir. Sıfır "en eski" demektir: yerelde aynı kayıt ya da
 * silme kaydı varsa o kalır, yoksa eski kayıt eksik yeri doldurur.
 * Görünen tarihler (`createdAt`, `addedAt`) için dışa aktarma anı kullanılır.
 */
const UNKNOWN_UPDATED_AT = new Date(0).toISOString();

/** `__proto__` gibi anahtarlar düz nesnede prototipi değiştirebilir; hiç okunmaz. */
const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function safeEntries(value: unknown): [string, unknown][] {
  return isRecord(value) ? Object.entries(value).filter(([key]) => !UNSAFE_KEYS.has(key)) : [];
}

/**
 * Firestore zaman damgasını ISO metnine çevirir. Eski dosyada `{ _seconds, _nanoseconds }`
 * biçimindedir; `{ seconds, nanoseconds }`, ISO metni ve milisaniye de kabul edilir.
 * Çözülemeyen değer `undefined` döner ve yerine çağıranın yedeği kullanılır.
 */
export function legacyTimestampToIso(value: unknown): string | undefined {
  let ms: number | undefined;
  if (typeof value === "string" && value.length <= 64) ms = Date.parse(value);
  else if (typeof value === "number") ms = value;
  else if (isRecord(value)) {
    const seconds = value._seconds ?? value.seconds;
    const nanos = value._nanoseconds ?? value.nanoseconds ?? 0;
    if (typeof seconds === "number" && typeof nanos === "number" && Number.isFinite(nanos)) {
      ms = seconds * 1000 + Math.floor(nanos / 1_000_000);
    }
  }
  if (ms === undefined || !Number.isFinite(ms)) return undefined;
  const date = new Date(ms);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

/**
 * Eski dışa aktarmanın üst yapısı: üç alan da olmalı (`exportedAt` metni, `profile` ve
 * `taggedItems` nesnesi), `app` ve `schemaVersion` olmamalı. `{ "profile": {} }` gibi
 * ilgisiz bir JSON eski dosya sayılmaz; "FolderPls dosyası değil" hatası alır.
 */
export function isLegacyExport(raw: unknown): raw is JsonRecord {
  if (!isRecord(raw) || raw.app !== undefined || raw.schemaVersion !== undefined) return false;
  return typeof raw.exportedAt === "string" && isRecord(raw.profile) && isRecord(raw.taggedItems);
}

interface Converted {
  draft: JsonRecord;
  /** Dönüştürücünün kendisinin atladığı kayıt (nesne olmayan, adsız etiket vb.). */
  skipped: number;
  /** Rengi `#RRGGBB` olmadığı için varsayılan renge çevrilen etiket sayısı. */
  recolored: number;
}

interface ConvertContext {
  /** Görünen tarih (`createdAt`, `addedAt`) bilinmiyorsa: dışa aktarma anı. */
  shownFallback: string;
  skip: () => void;
  recolor: () => void;
}

/** Bilinen ilk zaman damgası; hiçbiri yoksa birleştirmede en eski sayılan sıfır. */
function updatedAtOf(...candidates: unknown[]): string {
  for (const candidate of candidates) {
    const iso = legacyTimestampToIso(candidate);
    if (iso) return iso;
  }
  return UNKNOWN_UPDATED_AT;
}

/** Etiket haritası `{ [id]: { id, name, color, createdAt } }` → dizi. */
function convertLabels(raw: unknown, ctx: ConvertContext): JsonRecord[] {
  return safeEntries(raw).flatMap(([id, label]) => {
    if (!isRecord(label) || typeof label.name !== "string" || !label.name) {
      ctx.skip();
      return [];
    }
    if (!isValidLabelColor(label.color)) ctx.recolor();
    return [
      {
        id,
        name: label.name,
        color: isValidLabelColor(label.color) ? label.color : LEGACY_DEFAULT_LABEL_COLOR,
        createdAt: legacyTimestampToIso(label.createdAt) ?? ctx.shownFallback,
        // Eski etiketin "son değişiklik" alanı yoktu; en iyi bilinen zaman oluşturma anı.
        updatedAt: updatedAtOf(label.updatedAt, label.createdAt),
      },
    ];
  });
}

function convertPropertyDefinitions(raw: unknown, ctx: ConvertContext): JsonRecord[] {
  return safeEntries(raw).flatMap(([id, definition]) => {
    if (!isRecord(definition)) {
      ctx.skip();
      return [];
    }
    return [
      {
        id,
        name: definition.name,
        type: definition.type,
        // Nesne olmayan seçenek olduğu gibi geçer; `parseSnapshot` atar ve `trimmed` ile sayar.
        options: Array.isArray(definition.options)
          ? definition.options.map((option) =>
              isRecord(option) ? { ...pick(option, ["id", "name", "color", "textColor", "isPreset"]), createdAt: legacyTimestampToIso(option.createdAt) } : option
            )
          : definition.options,
        isBuiltin: definition.isBuiltin,
        createdAt: legacyTimestampToIso(definition.createdAt) ?? ctx.shownFallback,
        updatedAt: updatedAtOf(definition.updatedAt, definition.createdAt),
      },
    ];
  });
}

function pick(source: JsonRecord, keys: readonly string[]): JsonRecord {
  return Object.fromEntries(keys.filter((key) => source[key] !== undefined).map((key) => [key, source[key]]));
}

const ITEM_FIELDS = ["name", "type", "mimeType", "labels", "labelExpiries", "properties", "parentId"] as const;

/** Not ve ilişkilerin `createdAt`'ı da zaman damgası; çevrilmezse içe aktarma anına düşerdi. */
function withIsoCreatedAt(list: unknown, fallback: string): unknown {
  if (!Array.isArray(list)) return list;
  return list.map((entry) => (isRecord(entry) ? { ...entry, createdAt: legacyTimestampToIso(entry.createdAt) ?? fallback } : entry));
}

function convertItems(raw: unknown, ctx: ConvertContext): Map<string, JsonRecord> {
  const out = new Map<string, JsonRecord>();
  for (const [itemId, item] of safeEntries(raw)) {
    if (!isRecord(item)) {
      ctx.skip();
      continue;
    }
    const known = legacyTimestampToIso(item.updatedAt) ?? legacyTimestampToIso(item.addedAt);
    const shown = known ?? ctx.shownFallback;
    out.set(itemId, {
      itemId,
      ...pick(item, ITEM_FIELDS),
      notes: withIsoCreatedAt(item.notes, shown),
      relations: withIsoCreatedAt(item.relations, shown),
      addedAt: legacyTimestampToIso(item.addedAt) ?? shown,
      updatedAt: known ?? UNKNOWN_UPDATED_AT,
    });
  }
  return out;
}

/**
 * `profile.savedFilters` eski şemada tanımlıydı ama arayüz yazmadı; dosyada varsa
 * koleksiyon biçimiyle aynı olduğu için koleksiyon olarak alınır.
 */
function convertSavedFilters(raw: unknown, ctx: ConvertContext): JsonRecord[] {
  return safeEntries(raw).flatMap(([id, filter]) => {
    if (!isRecord(filter)) {
      ctx.skip();
      return [];
    }
    return [
      {
        ...pick(filter, ["name", "filterGroup", "icon", "color"]),
        id,
        createdAt: legacyTimestampToIso(filter.createdAt) ?? ctx.shownFallback,
        updatedAt: updatedAtOf(filter.updatedAt, filter.createdAt),
      },
    ];
  });
}

/** Eski dosyadan `schemaVersion: 1` taslağı kurar; doğrulama `parseSnapshot`'ta yapılır. */
export function convertLegacyExport(raw: JsonRecord): Converted {
  let skipped = 0;
  let recolored = 0;
  const exportedAt = legacyTimestampToIso(raw.exportedAt) ?? new Date().toISOString();
  const profile = isRecord(raw.profile) ? raw.profile : {};
  const ctx: ConvertContext = {
    shownFallback: exportedAt,
    skip: () => {
      skipped += 1;
    },
    recolor: () => {
      recolored += 1;
    },
  };

  // Çok eski hesaplarda öğeler belgenin içindeydi (`profile.taggedItems`); alt koleksiyondaki kopya kazanır.
  const items = convertItems(profile.taggedItems, ctx);
  for (const [itemId, item] of convertItems(raw.taggedItems, ctx)) items.set(itemId, item);

  return {
    draft: {
      schemaVersion: SNAPSHOT_SCHEMA_VERSION,
      app: SNAPSHOT_APP_ID,
      exportedAt,
      labels: convertLabels(profile.labels, ctx),
      items: [...items.values()],
      propertyDefinitions: convertPropertyDefinitions(profile.propertyDefinitions, ctx),
      collections: convertSavedFilters(profile.savedFilters, ctx),
      tombstones: [],
    },
    skipped,
    recolored,
  };
}

export type ImportSource = "snapshot" | "legacy";

export interface ParsedImport {
  snapshot: TagsSnapshot;
  /** Geçersiz olduğu için alınmayan kayıt sayısı (dönüştürücü + doğrulama). */
  skipped: number;
  /** Alınan kayıtlarda kesilen ya da atılan alan sayısı (bkz. `ParsedSnapshot.trimmed`). */
  trimmed: number;
  /** Yalnız eski biçimde: rengi varsayılana çevrilen etiket sayısı. */
  recolored: number;
  source: ImportSource;
}

/**
 * İçe aktarma dosyasını biçimine göre okur. Yeni biçim `parseSnapshot`'a olduğu gibi
 * gider; eski "Export my data" dosyası önce dönüştürülür, sonra aynı doğrulamadan geçer.
 */
export function parseImportFile(text: string): ParsedImport {
  if (text.length > MAX_SNAPSHOT_CHARS) throw new SnapshotError("too_large");
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError("invalid_json");
  }
  if (!isLegacyExport(raw)) return { ...parseSnapshot(text), recolored: 0, source: "snapshot" };

  const { draft, skipped, recolored } = convertLegacyExport(raw);
  const parsed = parseSnapshot(JSON.stringify(draft));
  return { snapshot: parsed.snapshot, skipped: skipped + parsed.skipped, trimmed: parsed.trimmed, recolored, source: "legacy" };
}
