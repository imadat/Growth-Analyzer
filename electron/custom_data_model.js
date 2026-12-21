(function initCustomDataModel(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.CustomDataModel = api;
}(typeof globalThis !== "undefined" ? globalThis : this, () => {
  const key = (item) => `Custom: ${item}`;
  const empty = () => ({ items: [], rows: [] });

  function number(value) {
    if (value == null || String(value).trim() === "") return null;
    if ((typeof value !== "number" && typeof value !== "string")
      || !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(String(value).trim())
      || !Number.isFinite(Number(value))) {
      throw new Error(`Enter a finite number or leave the cell blank: ${value}`);
    }
    return Number(value);
  }

  function normalize(raw = empty()) {
    if (!raw || !Array.isArray(raw.items) || !Array.isArray(raw.rows)) {
      throw new Error("Custom data must contain items and rows.");
    }
    const items = raw.items.map((item) => String(item).trim());
    if (items.some((item) => !item) || new Set(items).size !== items.length) {
      throw new Error("Custom item names must be nonempty and unique.");
    }
    const samples = new Set();
    const rows = raw.rows.map((row) => {
      const sample = String(row.sample ?? "").trim();
      if (!sample || samples.has(sample)) throw new Error("Sample names must be nonempty and unique. Use A.1, A.2 for replicates.");
      samples.add(sample);
      return { sample, values: Object.fromEntries(items.map((item) => [item, number(row.values?.[item])])) };
    });
    return { items, rows };
  }

  function calculatedOnly(rate) {
    if (!rate) return null;
    const items = rate.items.filter((item) => !Object.hasOwn(rate.customItems || {}, item));
    const samples = rate.calculatedSamples || rate.samples;
    const result = { ...rate, items: [...items], samples: [...samples] };
    ["values", "details"].forEach((field) => {
      result[field] = Object.fromEntries(samples.map((sample) => [sample,
        Object.fromEntries(items.map((item) => [item, rate[field]?.[sample]?.[item] ?? null])),
      ]));
    });
    delete result.customItems;
    delete result.calculatedSamples;
    return result;
  }

  function merge(rate, raw) {
    const custom = normalize(raw);
    const base = calculatedOnly(rate) || { items: [], samples: [], values: {}, details: {} };
    const activeRows = custom.items.length ? custom.rows : [];
    const samples = [...new Set([...base.samples, ...activeRows.map((row) => row.sample)])];
    const customItems = Object.fromEntries(custom.items.map((item) => [key(item), item]));
    if (base.items.some((item) => Object.hasOwn(customItems, item))) throw new Error("A custom item conflicts with a calculated item.");
    const values = Object.fromEntries(samples.map((sample) => [sample, { ...base.values[sample] }]));
    const details = Object.fromEntries(samples.map((sample) => [sample, { ...base.details[sample] }]));
    activeRows.forEach((row) => custom.items.forEach((item) => {
      values[row.sample][key(item)] = row.values[item];
      details[row.sample][key(item)] = { value: row.values[item], status: "custom" };
    }));
    return { ...base, samples, items: [...base.items, ...Object.keys(customItems)], values, details,
      calculatedSamples: [...base.samples], customItems };
  }

  // Paste a rectangular table copied from Excel, with Sample and item headers.
  // Validate the whole table before updating any existing values.
  function importTsv(raw, text) {
    const current = normalize(raw);
    const lines = String(text).replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").trimEnd().split("\n");
    const [sampleHeader, ...headers] = lines.shift().split("\t").map((cell) => cell.trim());
    if (!sampleHeader || !headers.length || !lines.length) throw new Error("Paste a header row (Sample, item names) followed by sample values, separated by tabs.");
    const imported = normalize({ items: headers, rows: lines.map((line, index) => {
      const [sample, ...cells] = line.split("\t");
      if (cells.length > headers.length) throw new Error(`Too many columns in pasted row ${index + 2}.`);
      return { sample, values: Object.fromEntries(headers.map((item, i) => [item, cells[i] ?? null])) };
    }) });
    const items = [...new Set([...current.items, ...imported.items])];
    const rows = new Map(current.rows.map((row) => [row.sample, row]));
    imported.rows.forEach((row) => rows.set(row.sample, {
      sample: row.sample, values: { ...rows.get(row.sample)?.values, ...row.values },
    }));
    return normalize({ items, rows: [...rows.values()] });
  }

  return { empty, key, number, normalize, calculatedOnly, merge, importTsv };
}));
