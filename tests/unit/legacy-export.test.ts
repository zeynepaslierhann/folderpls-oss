import "fake-indexeddb/auto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { IndexedDbLabelStore } from "@/lib/storage/indexeddb-label-store";
import {
  convertLegacyExport,
  isLegacyExport,
  LEGACY_DEFAULT_LABEL_COLOR,
  legacyTimestampToIso,
  parseImportFile,
} from "@/lib/storage/legacy-export";
import { buildSnapshot, MAX_SNAPSHOT_CHARS, parseSnapshot, serializeSnapshot, SnapshotError, type TagsSnapshot } from "@/lib/storage/snapshot";
import { summarizeImport } from "@/lib/storage/import-summary";
import { getTranslation } from "@/lib/i18n/i18n";
import { MAX_NOTE_CONTENT_LENGTH, MAX_RELATION_NOTE_LENGTH } from "@/lib/tagged-items/validation";

/** Uydurma veri: eski `GET /api/user/export` çıktısının biçimi, gerçek kullanıcı değil. */
const SAMPLE_TEXT = readFileSync(path.join(__dirname, "../fixtures/legacy-export-sample.json"), "utf8");
const sample = () => JSON.parse(SAMPLE_TEXT) as Record<string, unknown>;
const ts = (seconds: number, nanos = 0) => ({ _seconds: seconds, _nanoseconds: nanos });
const legacyFile = (over: Record<string, unknown>) => JSON.stringify({ exportedAt: "2026-11-12T09:00:00.000Z", profile: {}, taggedItems: {}, ...over });
const errorCode = (fn: () => unknown) => {
  try {
    fn();
  } catch (err) {
    return (err as SnapshotError).code;
  }
  return null;
};

const EXPECTED: TagsSnapshot = buildSnapshot(
  {
    labels: [
      { id: "lbl_fatura", name: "Fatura", color: "#B5473A", createdAt: "2026-01-01T00:00:00.123Z", updatedAt: "2026-01-01T00:00:00.123Z" },
      { id: "lbl_sozlesme", name: "Sözleşme", color: "#4A8552", createdAt: "2026-01-02T00:00:00.000Z", updatedAt: "2026-01-02T00:00:00.000Z" },
      { id: "lbl_eski_renk", name: "Arşiv", color: LEGACY_DEFAULT_LABEL_COLOR, createdAt: "2026-01-03T00:00:00.000Z", updatedAt: "2026-01-03T00:00:00.000Z" },
    ],
    items: [
      {
        itemId: "1AbcDefGhiJklMnoPqrStuVwx",
        name: "kasim-faturasi.pdf",
        type: "file",
        mimeType: "application/pdf",
        labels: ["lbl_fatura", "lbl_sozlesme"],
        labelExpiries: { lbl_fatura: 1798761600000 },
        properties: { status: "todo", prop_tutar: 1250.5 },
        notes: [
          { id: "note_1", type: "todo", content: "Muhasebeye gönder", checked: false, createdAt: "2026-01-06T00:00:00.500Z" },
          { id: "note_2", type: "heading", content: "Ödeme bilgisi", createdAt: "2026-01-06T00:00:01.000Z" },
        ],
        relations: [{ targetFileId: "1ZyxWvuTsrQpoNmlKjiHgfEdc", relationType: "reference", note: "Sözleşmesi", createdAt: "2026-01-07T00:00:00.000Z" }],
        parentId: "1ParentFolderIdExample",
        addedAt: "2026-01-05T00:00:00.000Z",
        updatedAt: "2026-01-08T00:00:00.000Z",
      },
      {
        itemId: "1ZyxWvuTsrQpoNmlKjiHgfEdc",
        name: "Sözleşmeler",
        type: "folder",
        mimeType: "application/vnd.google-apps.folder",
        labels: ["lbl_sozlesme", "lbl_eski_renk"],
        properties: { status: "done" },
        notes: [],
        relations: [],
        addedAt: "2026-01-09T00:00:00.000Z",
        updatedAt: "2026-01-09T00:00:00.000Z",
      },
    ],
    propertyDefinitions: [
      {
        id: "status",
        name: "Durum",
        type: "status",
        options: [
          { id: "todo", name: "Yapılacak", color: "#9A7B12", isPreset: true },
          { id: "done", name: "Bitti", color: "#4A8552", textColor: "#FFFFFF", isPreset: true, createdAt: "2026-01-01T00:00:00.000Z" },
        ],
        isBuiltin: true,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
      { id: "prop_tutar", name: "Tutar", type: "number", createdAt: "2026-01-04T00:00:00.000Z", updatedAt: "2026-01-05T00:00:00.000Z" },
    ],
    collections: [],
    tombstones: [],
  },
  "2026-11-12T09:00:00.000Z"
);

describe("eski dışa aktarma: tanıma", () => {
  it("eski dosyayı tanır, yeni biçimi ve ilgisiz JSON'u tanımaz", () => {
    expect(isLegacyExport(sample())).toBe(true);
    expect(isLegacyExport({ exportedAt: "x", profile: {}, taggedItems: {} })).toBe(true);
    expect(isLegacyExport({ exportedAt: "x", profile: {} })).toBe(false);
    expect(isLegacyExport({ profile: {}, taggedItems: {} })).toBe(false);
    expect(isLegacyExport({ profile: {} })).toBe(false);
    expect(isLegacyExport(JSON.parse(serializeSnapshot(EXPECTED)))).toBe(false);
    expect(isLegacyExport({ profile: {}, app: "folderpls-tags" })).toBe(false);
    expect(isLegacyExport({ profile: [], taggedItems: {} })).toBe(false);
    expect(isLegacyExport({ profile: {}, taggedItems: [] })).toBe(false);
    expect(isLegacyExport({ error: "Export failed" })).toBe(false);
    expect(isLegacyExport(null)).toBe(false);
  });
});

describe("eski dışa aktarma: zaman damgası", () => {
  it("Firestore `{ _seconds, _nanoseconds }` ISO'ya milisaniyesiyle çevrilir", () => {
    expect(legacyTimestampToIso(ts(1767225600, 999_999_999))).toBe("2026-01-01T00:00:00.999Z");
    expect(legacyTimestampToIso({ seconds: 1767225600, nanoseconds: 0 })).toBe("2026-01-01T00:00:00.000Z");
    expect(legacyTimestampToIso("2026-01-01T00:00:00.000Z")).toBe("2026-01-01T00:00:00.000Z");
    expect(legacyTimestampToIso(1767225600000)).toBe("2026-01-01T00:00:00.000Z");
  });

  it("çözülemeyen değer `undefined`", () => {
    for (const bad of [null, undefined, "dün", {}, { _seconds: "1" }, { _seconds: Infinity }, { _seconds: 1e20 }, [], NaN, "x".repeat(65)]) {
      expect(legacyTimestampToIso(bad)).toBeUndefined();
    }
  });
});

describe("eski dışa aktarma: dönüşüm", () => {
  it("gerçekçi örnek birebir dönüşür, hiçbir kayıt atlanmaz", () => {
    const result = parseImportFile(SAMPLE_TEXT);
    expect(result.source).toBe("legacy");
    expect(result.skipped).toBe(0);
    expect(result.trimmed).toBe(0);
    expect(result.recolored).toBe(1);
    expect(result.snapshot).toEqual(EXPECTED);
  });

  it("hesap, faturalama, deneme ve Drive alanları dosyaya girmez", () => {
    const text = serializeSnapshot(parseImportFile(SAMPLE_TEXT).snapshot);
    for (const leaked of ["ornek@example.com", "uid_ornek_000", "Örnek Kullanıcı", "avatar.png", "on_trial", "trialEndsAt", "planId", "1FolderPlsRootFolderExample", "lsSubscriptionItemId", "migrationStatus"]) {
      expect(text).not.toContain(leaked);
    }
  });

  it("etiket bitiş tarihleri ve notlar korunur; not tarihi içe aktarma anına düşmez", () => {
    const [invoice] = parseImportFile(SAMPLE_TEXT).snapshot.items;
    expect(invoice.labelExpiries).toEqual({ lbl_fatura: 1798761600000 });
    expect(invoice.notes.map((note) => [note.id, note.content, note.createdAt])).toEqual([
      ["note_1", "Muhasebeye gönder", "2026-01-06T00:00:00.500Z"],
      ["note_2", "Ödeme bilgisi", "2026-01-06T00:00:01.000Z"],
    ]);
  });

  it("dönüşen dosya yeni biçimde dışa aktarılıp yeniden okununca aynı kalır", () => {
    const { snapshot } = parseImportFile(SAMPLE_TEXT);
    expect(parseSnapshot(serializeSnapshot(snapshot))).toEqual({ snapshot, skipped: 0, trimmed: 0 });
  });

  it("depoya içe aktarılır; etiketler ve öğeler panelde okunur biçimde döner", async () => {
    const store = new IndexedDbLabelStore(`legacy-import-${Date.now()}`);
    const stats = await store.importSnapshot(parseImportFile(SAMPLE_TEXT).snapshot);
    expect(stats.added).toBe(7);
    const { labels } = await store.loadDefinitions();
    expect(labels.map((label) => label.name).sort()).toEqual(["Arşiv", "Fatura", "Sözleşme"]);
    const items = await store.listTaggedItems();
    expect(items["1AbcDefGhiJklMnoPqrStuVwx"].labelExpiries).toEqual({ lbl_fatura: 1798761600000 });
    expect(items["1AbcDefGhiJklMnoPqrStuVwx"].notes[0].createdAt.toISOString()).toBe("2026-01-06T00:00:00.500Z");
  });

  it("çok eski hesapların belge içindeki öğeleri alınır, alt koleksiyondaki kopya kazanır", () => {
    const item = (name: string) => ({ name, labels: [], addedAt: ts(1767225600), updatedAt: ts(1767225600) });
    const { snapshot } = parseImportFile(
      legacyFile({
        profile: { taggedItems: { fileOnlyInProfile: item("eski.pdf"), fileInBoth: item("belge-ici.pdf") } },
        taggedItems: { fileInBoth: item("alt-koleksiyon.pdf") },
      })
    );
    expect(Object.fromEntries(snapshot.items.map((entry) => [entry.itemId, entry.name]))).toEqual({
      fileOnlyInProfile: "eski.pdf",
      fileInBoth: "alt-koleksiyon.pdf",
    });
  });

  it("koleksiyonlar dosyada yok: boş gelir; yalnız `savedFilters` varsa koleksiyon olur", () => {
    expect(parseImportFile(SAMPLE_TEXT).snapshot.collections).toEqual([]);
    const { snapshot } = parseImportFile(
      legacyFile({
        profile: { savedFilters: { sf1: { name: "Faturalar", filterGroup: { logic: "and", conditions: [] }, createdAt: ts(1767225600) } } },
      })
    );
    expect(snapshot.collections).toEqual([
      { id: "sf1", name: "Faturalar", filterGroup: { logic: "and", conditions: [] }, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" },
    ]);
  });

  it("tarihi olmayan kayıt atlanmaz: birleştirme anahtarı Unix sıfırı, görünen tarih dışa aktarma anı", () => {
    const { snapshot, skipped } = parseImportFile(
      legacyFile({
        profile: { updatedAt: ts(1790000000), labels: { l1: { name: "Tarihsiz", color: "#B5473A" } } },
        taggedItems: { f1: { labels: ["l1"], notes: [{ id: "n", content: "x" }] } },
      })
    );
    expect(skipped).toBe(0);
    expect(snapshot.labels[0]).toMatchObject({ createdAt: "2026-11-12T09:00:00.000Z", updatedAt: "1970-01-01T00:00:00.000Z" });
    expect(snapshot.items[0]).toMatchObject({ itemId: "f1", addedAt: "2026-11-12T09:00:00.000Z", updatedAt: "1970-01-01T00:00:00.000Z" });
    expect(snapshot.items[0].notes[0].createdAt).toBe("2026-11-12T09:00:00.000Z");
  });
});

describe("eski dışa aktarma: bozuk ve kötü niyetli girdi", () => {
  it("ilgisiz JSON eski dosya sayılmaz, anlaşılır hatayla reddedilir", () => {
    for (const text of ['{"profile":{}}', '{"exportedAt":"2026-11-12T09:00:00.000Z","profile":{}}', '{"profile":{},"taggedItems":{}}', '{"user":"x"}']) {
      expect(errorCode(() => parseImportFile(text))).toBe("not_folderpls");
    }
  });

  it("bozuk JSON, çok büyük dosya ve tanınmayan yapı reddedilir", () => {
    expect(errorCode(() => parseImportFile("{ profile: "))).toBe("invalid_json");
    expect(errorCode(() => parseImportFile(" ".repeat(MAX_SNAPSHOT_CHARS + 1)))).toBe("too_large");
    expect(errorCode(() => parseImportFile(JSON.stringify({ profile: {}, taggedItems: "x" })))).toBe("not_folderpls");
    expect(errorCode(() => parseImportFile(JSON.stringify({ error: "Export failed" })))).toBe("not_folderpls");
    expect(errorCode(() => parseImportFile("[]"))).toBe("not_folderpls");
  });

  it("geçersiz kayıtlar atlanır ve sayılır", () => {
    const { snapshot, skipped, trimmed } = parseImportFile(
      legacyFile({
        profile: {
          labels: { ok: { name: "Tamam", color: "#B5473A", createdAt: ts(1767225600) }, adsiz: { color: "#B5473A" }, sayi: 5, [`${"x".repeat(200)}`]: { name: "uzun kimlik" } },
          propertyDefinitions: { kotu: { name: "Tür yok" }, metin: "x" },
        },
        taggedItems: {
          "../yol": { labels: [] },
          dizi: [],
          etiketDizisiDegil: { labels: "lbl" },
          notBozuk: { notes: [{ content: 42 }] },
        },
      })
    );
    expect(snapshot.labels.map((label) => label.id)).toEqual(["ok"]);
    // Etiket dizisi bozuk ya da notu okunamayan öğe kalır; yalnız bozuk alan atılır.
    expect(snapshot.items.map((entry) => [entry.itemId, entry.labels, entry.notes])).toEqual([
      ["etiketDizisiDegil", [], []],
      ["notBozuk", [], []],
    ]);
    expect(snapshot.propertyDefinitions).toEqual([]);
    // atlanan: adsız, sayı, uzun kimlikli etiket; türsüz ve metin özellik; "../yol" ve dizi öğe
    expect(skipped).toBe(7);
    expect(trimmed).toBe(2);
  });

  it("prototip kirliliği: `__proto__` / `constructor` anahtarları okunmaz", () => {
    const text =
      '{"exportedAt":"2026-11-12T09:00:00.000Z","profile":{"labels":{"__proto__":{"name":"kirli","color":"#B5473A"},"constructor":{"name":"kirli","color":"#B5473A"}},' +
      '"propertyDefinitions":{"__proto__":{"name":"x","type":"text"}}},' +
      '"taggedItems":{"__proto__":{"labels":["x"]},"f1":{"labels":[],"properties":{"__proto__":{"polluted":true},"ok":"evet"},"labelExpiries":{"__proto__":1,"l":2}}}}';
    const { snapshot } = parseImportFile(text);
    expect(snapshot.labels).toEqual([]);
    expect(snapshot.propertyDefinitions).toEqual([]);
    expect(snapshot.items.map((entry) => entry.itemId)).toEqual(["f1"]);
    expect(snapshot.items[0].properties).toEqual({ ok: "evet" });
    expect(snapshot.items[0].labelExpiries).toEqual({ l: 2 });
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.getPrototypeOf(snapshot.items[0].properties)).toBe(Object.prototype);
  });

  it("parseSnapshot sınırları dönüşen veriye de uygulanır: renk, uzunluk, sayı", () => {
    const { snapshot, skipped, trimmed, recolored } = parseImportFile(
      legacyFile({
        profile: {
          labels: { l1: { name: "x".repeat(2000), color: "#B5473A" }, l2: { name: "Renk", color: "red;background:url(x)" } },
          propertyDefinitions: { p1: { name: "Seçim", type: "select", options: [{ id: "o1", name: "A", color: "url(javascript:x)" }] } },
        },
        taggedItems: {
          f1: {
            properties: Object.fromEntries(Array.from({ length: 300 }, (_, index) => [`p${index}`, "v"])),
            notes: Array.from({ length: 501 }, (_, index) => ({ id: `n${index}`, content: "x" })),
          },
          f2: { properties: { uzun: "x".repeat(2000), dizi: Array.from({ length: 101 }, () => "v") } },
        },
      })
    );
    expect(snapshot.labels.map((label) => [label.id, label.name.length, label.color])).toEqual([
      ["l1", 1024, "#B5473A"],
      ["l2", 4, LEGACY_DEFAULT_LABEL_COLOR],
    ]);
    expect(recolored).toBe(1);
    expect(snapshot.propertyDefinitions[0].options?.[0].color).toBe("#476CA6");
    // 501 not ve 300 özellik öğeyi düşürmez: fazlası atılır.
    expect(snapshot.items.map((entry) => [entry.itemId, entry.notes.length, Object.keys(entry.properties).length])).toEqual([
      ["f1", 500, 200],
      ["f2", 0, 2],
    ]);
    expect(snapshot.items[1].properties).toEqual({ uzun: "x".repeat(1024), dizi: Array.from({ length: 100 }, () => "v") });
    expect(skipped).toBe(0);
    // etiket adı 1 + seçenek rengi 1 + 1 fazla not + 100 fazla özellik + uzun metin 1 + 1 fazla dizi öğesi
    expect(trimmed).toBe(105);
  });

  it("dönüştürücü yalnız `schemaVersion: 1` taslağı üretir; sonuç yeni doğrulamadan geçer", () => {
    const { draft } = convertLegacyExport(sample());
    expect(draft).toMatchObject({ schemaVersion: 1, app: "folderpls-tags", tombstones: [] });
    expect(parseSnapshot(JSON.stringify(draft)).snapshot).toEqual(EXPECTED);
  });
});

describe("yeni biçim etkilenmez", () => {
  it("yeni biçim dosyası parseSnapshot ile aynı sonucu verir", () => {
    const text = serializeSnapshot(EXPECTED);
    expect(parseImportFile(text)).toEqual({ ...parseSnapshot(text), recolored: 0, source: "snapshot" });
  });

  it("yeni biçimin hata kodları aynı", () => {
    expect(errorCode(() => parseImportFile(JSON.stringify({ app: "folderpls-tags", schemaVersion: 2 })))).toBe("unsupported_version");
    expect(errorCode(() => parseImportFile(JSON.stringify({ app: "baska" })))).toBe("not_folderpls");
    expect(errorCode(() => parseImportFile(JSON.stringify({ app: "folderpls-tags", schemaVersion: 1, profile: {} })))).toBe(null);
  });
});

describe("öğe korunur: not ve ilişki sınırı aşınca yalnız aşan kısım gider", () => {
  const T = "2026-01-01T00:00:00.000Z";
  const fileWith = (fields: Record<string, unknown>) =>
    JSON.stringify({
      schemaVersion: 1,
      app: "folderpls-tags",
      exportedAt: T,
      items: [{ itemId: "f1", name: "a.pdf", type: "file", labels: ["l1"], properties: { durum: "açık" }, addedAt: T, updatedAt: T, ...fields }],
    });

  it("50.000 karakteri aşan not kesilir; öğenin etiketleri ve özellikleri kalır", () => {
    const { snapshot, skipped, trimmed } = parseSnapshot(fileWith({ notes: [{ id: "n1", content: "x".repeat(MAX_NOTE_CONTENT_LENGTH + 10) }, { id: "n2", content: "kısa" }] }));
    expect(skipped).toBe(0);
    expect(trimmed).toBe(1);
    const [entry] = snapshot.items;
    expect(entry.labels).toEqual(["l1"]);
    expect(entry.properties).toEqual({ durum: "açık" });
    expect(entry.notes.map((note) => note.content.length)).toEqual([MAX_NOTE_CONTENT_LENGTH, 4]);
  });

  it("500'den fazla not: ilk 500 kalır, fazlası sayılır", () => {
    const notes = Array.from({ length: 510 }, (_, index) => ({ id: `n${index}`, content: `${index}` }));
    const { snapshot, skipped, trimmed } = parseSnapshot(fileWith({ notes }));
    expect([skipped, trimmed, snapshot.items[0].notes.length]).toEqual([0, 10, 500]);
    expect(snapshot.items[0].labels).toEqual(["l1"]);
  });

  it("ilişki: uzun not kesilir, okunamayan not atılır, hedefi geçersiz ilişki atılır; hepsi sayılır", () => {
    const { snapshot, skipped, trimmed } = parseSnapshot(
      fileWith({
        relations: [
          { targetFileId: "f2", note: "y".repeat(MAX_RELATION_NOTE_LENGTH + 1) },
          { targetFileId: "f3", note: { kotu: true } },
          { targetFileId: "../x" },
          "bozuk",
        ],
      })
    );
    expect(skipped).toBe(0);
    expect(trimmed).toBe(4);
    expect(snapshot.items[0].relations.map((relation) => [relation.targetFileId, relation.note?.length])).toEqual([
      ["f2", MAX_RELATION_NOTE_LENGTH],
      ["f3", undefined],
    ]);
  });

  it("sessizce düşen her alan türü sayılır", () => {
    const cases: [string, Record<string, unknown>][] = [
      ["null özellik", { properties: { durum: "açık", bos: null } }],
      ["nesne özellik", { properties: { durum: "açık", nesne: {} } }],
      ["güvensiz özellik anahtarı", { properties: JSON.parse('{"durum":"açık","__proto__":"x"}') }],
      ["uzun ad (kesilir)", { name: "a".repeat(1025) }],
      ["metin olmayan ad", { name: 5 }],
      ["geçersiz etiket kimliği", { labels: ["l1", "", 7] }],
      ["dizi olmayan etiketler", { labels: "l1" }],
      ["geçersiz tür", { type: "drive" }],
      ["uzun mimeType", { mimeType: "m".repeat(1025) }],
      ["geçersiz parentId", { parentId: "../ust" }],
      ["geçersiz bitiş tarihi", { labelExpiries: { l1: "yarın", l2: 5 } }],
      ["dizi olmayan notlar", { notes: "not" }],
      ["dizi olmayan özellikler", { properties: "x" }],
    ];
    for (const [name, fields] of cases) {
      const { snapshot, skipped, trimmed } = parseSnapshot(fileWith(fields));
      expect([name, skipped, snapshot.items.length, trimmed > 0]).toEqual([name, 0, 1, true]);
    }
    const counts = (fields: Record<string, unknown>) => parseSnapshot(fileWith(fields)).trimmed;
    expect(counts({ labels: ["l1", "", 7] })).toBe(2);
    expect(counts({ labelExpiries: { l1: "yarın", l2: 5 } })).toBe(1);
  });

  it("özellik tanımında geçersiz seçenek ve renk sayılır, tanım kalır", () => {
    const { snapshot, skipped, trimmed } = parseSnapshot(
      JSON.stringify({
        schemaVersion: 1,
        app: "folderpls-tags",
        exportedAt: T,
        propertyDefinitions: [
          { id: "p", name: "P", type: "select", createdAt: T, updatedAt: T, options: [{ id: "o", name: "O", color: "url(x)" }, "bozuk", { name: "kimliksiz" }] },
        ],
      })
    );
    expect(skipped).toBe(0);
    expect(trimmed).toBe(3);
    expect(snapshot.propertyDefinitions[0].options?.map((option) => option.id)).toEqual(["o"]);
  });
});

describe("eski dosya depoya: birleşme sonucu ve yereldeki değişiklikler", () => {
  let counter = 0;
  const newStore = () => new IndexedDbLabelStore(`legacy-merge-${++counter}-${Date.now()}`);
  const tr = (key: string) => getTranslation("tr", key);

  it("aynı dosya ikinci kez içe aktarılınca hiçbir şey değişmez ve özet bunu söyler", async () => {
    const store = newStore();
    const parsed = parseImportFile(SAMPLE_TEXT);
    const first = await store.importSnapshot(parsed.snapshot);
    const second = await store.importSnapshot(parseImportFile(SAMPLE_TEXT).snapshot);
    expect(first).toEqual({ added: 7, updated: 0, removed: 0, tombstones: 0 });
    expect(second).toEqual({ added: 0, updated: 0, removed: 0, tombstones: 0 });
    expect(summarizeImport(tr, parsed, second).title).toMatch(/^Yeni ya da değişen kayıt yok/);
  });

  it("panel özeti dosya sayısını değil gerçek birleşme sonucunu gösterir", async () => {
    const store = newStore();
    const parsed = parseImportFile(SAMPLE_TEXT);
    const stats = await store.importSnapshot(parsed.snapshot);
    const summary = summarizeImport(tr, parsed, stats);
    expect(summary.title).toBe(`Eski sürümden alındı: ${stats.added} yeni, ${stats.updated} güncellenen kayıt. Dosyada 3 etiket ve 2 öğe vardı; 0 kayıt atlandı.`);
    expect(summary.details).toContain("1 etiketin rengi tanınmadı, varsayılan renge çevrildi.");
    expect(summary.details).toContain(tr("localData.importedLegacyNoCollections"));
    const en = summarizeImport((key) => getTranslation("en", key), parsed, stats);
    expect(en.title).toBe("Imported from the earlier version: 7 new, 0 updated records. The file had 3 labels and 2 items; 0 records skipped.");
  });

  it("kesilen alan varsa yeni biçimde de özet söyler", () => {
    const text = JSON.stringify({ schemaVersion: 1, app: "folderpls-tags", exportedAt: "2026-01-01T00:00:00.000Z", items: [{ itemId: "f1", labels: ["", "l1"], updatedAt: "2026-01-01T00:00:00.000Z" }] });
    const summary = summarizeImport(tr, parseImportFile(text), { added: 1, updated: 0, removed: 0, tombstones: 0 });
    expect(summary.title).toBe("Birleştirildi: 1 yeni, 0 güncel, 0 silinen, 0 atlanan.");
    expect(summary.details).toEqual(["1 alan sınırı aştığı ya da geçersiz olduğu için kısaltıldı veya atıldı; kayıtları korundu."]);
  });

  it("yerelde silinmiş etiket eski dosyayla geri gelmez", async () => {
    const store = newStore();
    await store.createLabel({ id: "lbl_fatura", name: "Fatura", color: "#B5473A" });
    await store.updateLabels([], ["lbl_fatura"]);
    await store.importSnapshot(parseImportFile(SAMPLE_TEXT).snapshot);
    const { labels } = await store.loadDefinitions();
    expect(labels.map((label) => label.id).sort()).toEqual(["lbl_eski_renk", "lbl_sozlesme"]);
    const items = await store.listTaggedItems();
    expect(items["1AbcDefGhiJklMnoPqrStuVwx"].labels).toEqual(["lbl_sozlesme"]);
    expect(items["1AbcDefGhiJklMnoPqrStuVwx"].labelExpiries).toBeUndefined();
  });

  it("yereldeki daha yeni düzenleme korunur; tarihsiz eski kayıt yereli geçemez", async () => {
    const store = newStore();
    await store.createLabel({ id: "lbl_sozlesme", name: "Sözleşmeler (yeni ad)", color: "#2C8090" });
    await store.createLabel({ id: "tarihsiz", name: "Yerel ad", color: "#2C8090" });
    const sample = JSON.parse(SAMPLE_TEXT) as { profile: { updatedAt: unknown; labels: Record<string, unknown> } };
    // profile.updatedAt'ı gelecekte bile olsa tarihsiz kayıt ona göre tarihlenmez.
    sample.profile.updatedAt = ts(4102444800);
    sample.profile.labels.tarihsiz = { name: "Eski ad", color: "#B5473A" };
    const stats = await store.importSnapshot(parseImportFile(JSON.stringify(sample)).snapshot);
    const { labels } = await store.loadDefinitions();
    const byId = Object.fromEntries(labels.map((label) => [label.id, label.name]));
    expect(byId.lbl_sozlesme).toBe("Sözleşmeler (yeni ad)");
    expect(byId.tarihsiz).toBe("Yerel ad");
    expect(byId.lbl_fatura).toBe("Fatura");
    expect(stats.updated).toBe(0);
  });
});
