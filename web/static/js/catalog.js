// Keep URL, record and filter semantics independent of the DOM.
export const types = ["实验型", "综述", "软件与算法", "资源型", "临床试验", "Benchmark", "其他"];
export const sources = { pubmed: "PubMed", journal: "期刊", preprint: "预印本" };
export const number = n => n.toLocaleString("zh-CN");
export const recordKey = r => r.uid || (r.pmid ? "pmid:" + r.pmid : r.doi ? "doi:" + r.doi : "");
export const sourceOf = r => r.is_preprint ? "preprint" : r.source === "pubmed" ? "pubmed" : "journal";

export function paperLink(r) {
  if (/^https?:\/\//i.test(r.url)) return r.url;
  if (r.pmid) return `https://pubmed.ncbi.nlm.nih.gov/${encodeURIComponent(r.pmid)}/`;
  return r.doi ? "https://doi.org/" + r.doi : "";
}

export function readQuery(search, defaultView) {
  const p = new URLSearchParams(search);
  const choice = (key, options, fallback) => options.includes(p.get(key)) ? p.get(key) : fallback;
  const selected = (key, options) => new Set((p.get(key) || "").split(",").map(x => x.trim()).filter(x => options.includes(x)));
  return {
    q: (p.get("q") || "").trim(),
    type: selected("type", types),
    source: selected("source", Object.keys(sources)),
    year: /^\d{4}$/.test(p.get("year")) ? p.get("year") : "",
    minimum: Math.max(0, parseFloat(p.get("if_min")) || 0),
    page: Math.max(1, parseInt(p.get("page"), 10) || 1),
    size: Number(choice("size", ["50", "100", "200"], "50")),
    sort: choice("sort", ["pub_date", "pmid", "journal_if", "article_type"], "pub_date"),
    dir: choice("dir", ["asc", "desc"], "desc"),
    view: choice("view", ["table", "card", "full"], defaultView),
    saved: p.get("saved") === "1",
  };
}

export function writeQuery(state, defaultView) {
  const p = new URLSearchParams();
  if (state.q) p.set("q", state.q);
  for (const key of ["type", "source"]) {
    if (state[key].size) p.set(key, [...state[key]].join(","));
  }
  if (state.year) p.set("year", state.year);
  if (state.minimum > 0) p.set("if_min", state.minimum);
  if (state.page > 1) p.set("page", state.page);
  if (state.size !== 50) p.set("size", state.size);
  if (state.sort !== "pub_date") p.set("sort", state.sort);
  if (state.dir !== "desc") p.set("dir", state.dir);
  if (state.view !== defaultView) p.set("view", state.view);
  if (state.saved) p.set("saved", "1");
  return p.toString();
}

const searchText = new WeakMap();
function searchable(r) {
  if (!searchText.has(r)) {
    searchText.set(r, [
      r.title, r.summary_zh, r.disease, r.study_object, r.journal, r.authors,
      r.innovation, r.limitation, r.sample_size, r.pmid, r.doi,
    ].join(" ").toLowerCase());
  }
  return searchText.get(r);
}

export function queryPapers(records, state, saved) {
  const q = state.q.toLowerCase();
  const { type, source, year, minimum, sort, dir } = state;
  const results = records.filter(r => {
    if (state.saved && !saved.has(recordKey(r))) return false;
    if (year && !r.pub_date?.startsWith(year)) return false;
    if (type.size && type.size < types.length && !type.has(r.article_type || "其他")) return false;
    if (source.size && !source.has(sourceOf(r))) return false;
    if (minimum > 0 && !(parseFloat(r.journal_if) >= minimum)) return false;
    return !q || searchable(r).includes(q);
  });

  const sign = dir === "asc" ? 1 : -1;
  return results.sort((a, b) => {
    const x = a[sort], y = b[sort];
    if (sort === "journal_if" || sort === "pmid") {
      if (!x || !y) return Number(!x) - Number(!y);
      return sign * (parseFloat(x) - parseFloat(y));
    }
    // Publication dates from build_data use year-first ISO strings, sometimes year only.
    return sign * (x || "").localeCompare(y || "", "zh-CN");
  });
}

async function arrayFrom(path) {
  const response = await fetch(path, { cache: "no-cache" });
  if (!response.ok) throw new Error(`${path} (HTTP ${response.status})`);
  const items = await response.json();
  if (!Array.isArray(items)) throw new Error(`${path} 数据格式异常`);
  return items;
}

// Prioritize the requested year. Only redraw twice, even for a long archive.
// A missing shard can be recovered from the full export on older deployments.
export async function loadCatalog(year, onPreview) {
  try {
    const index = await arrayFrom("data/index.json");
    const years = index.map(item => String(item.year)).sort().reverse();
    if (!years.length || !years.every(y => /^\d{4}$/.test(y))) throw new Error("年份索引无效");
    const first = years.includes(year) ? year : years[0];
    const load = y => arrayFrom(`data/${y}.json`);
    const initial = await load(first);
    if (years.length > 1) onPreview(initial, index);
    const rest = await Promise.all(years.filter(y => y !== first).map(load));
    const unique = new Map();
    for (const batch of [initial, ...rest]) {
      for (const r of batch) {
        const key = recordKey(r);
        if (key && !unique.has(key)) unique.set(key, r);
      }
    }
    return [...unique.values()];
  } catch (err) {
    console.warn("年度分片不可用，读取完整文献库", err);
    return arrayFrom("data.json");
  }
}

export function summarize(records) {
  const byYear = new Map(), journals = new Set(), counts = new Map();
  const add = (map, k) => map.set(k, (map.get(k) || 0) + 1);
  let latest = "";
  for (const r of records) {
    if (r.journal) journals.add(r.journal);
    if (r.pub_date > latest) latest = r.pub_date;
    const y = r.pub_date?.slice(0, 4);
    if (y) add(byYear, y);
    add(counts, sourceOf(r));
    add(counts, r.article_type || "其他");
  }
  const index = [...byYear].sort().map(([year, count]) => ({ year, count }));
  return { index, counts, journals: journals.size, latest };
}
