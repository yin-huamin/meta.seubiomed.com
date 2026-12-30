import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  loadCatalog, paperLink, queryPapers, readQuery, recordKey, summarize, writeQuery,
} from "../web/static/js/catalog.js";
import { renderPages, renderRecords } from "../web/static/js/results.js";

const papers = [
  { pmid: "81", title: "Data & Methods", pub_date: "2025-02-05", source: "pubmed",
    article_type: "实验型", journal_if: "10", journal: "Journal", authors: "Author A",
    summary_zh: "中文摘要", innovation: "创新", limitation: "局限", study_object: "研究对象",
    disease: "疾病", sample_size: "100", journal_jcr: "Q1", journal_cas: "1" },
  { uid: "article-2", pmid: "101", title: "Second", pub_date: "2024", source: "openalex",
    article_type: "资源型", journal_if: "9.9", journal: "Journal" },
  { doi: "10.1234/demo", title: "Third", pub_date: "2025-03", source: "biorxiv",
    article_type: "资源型", is_preprint: true, journal: "bioRxiv" },
];

const query = (params, saved = new Set()) => queryPapers(papers, readQuery(params, "table"), saved);

test("URL round trip retains page, view, sort, multiple options and saved filter", () => {
  const state = readQuery("?year=2025&type=实验型,综述&source=pubmed,journal&q=A%26B&if_min=9.5&page=2&size=100&sort=pmid&dir=asc&view=full&saved=1", "card");
  assert.deepEqual(readQuery(writeQuery(state, "card"), "card"), state);
  assert.equal(state.q, "A&B");
  assert.equal(state.page, 2);
  assert.deepEqual(readQuery("?page=-5&size=999999&year=abc&dir=no&sort=no&view=no", "card"), readQuery("", "card"));
});

test("filters combine, numeric sorting works and missing IF stays last", () => {
  assert.deepEqual(query("type=实验型,资源型&year=2025&source=pubmed,journal&if_min=10"), [papers[0]]);
  assert.deepEqual(query("source=preprint"), [papers[2]]);
  assert.deepEqual(query("sort=journal_if&dir=asc"), [papers[1], papers[0], papers[2]]);
  assert.deepEqual(query("sort=pmid"), [papers[1], papers[0], papers[2]]);
  assert.deepEqual(query("saved=1", new Set(["pmid:81"])), [papers[0]]);
});

test("search covers original fields, identifiers and authors without case sensitivity", () => {
  for (const q of ["METHODS", "author a", "81", "疾病", "创新", "中文摘要", "研究对象", "100"]) {
    assert.deepEqual(query("q=" + q), [papers[0]]);
  }
  assert.deepEqual(query("q=10.1234/demo"), [papers[2]]);
  assert.deepEqual(query("q=absent"), []);
});

test("year loader previews requested year, deduplicates records and keeps preprints", async t => {
  const index = [{ year: "2024" }, { year: "2025" }];
  const responses = { "data/index.json": index, "data/2024.json": [papers[1]], "data/2025.json": papers };
  t.mock.method(globalThis, "fetch", async path => Response.json(responses[path]));
  const previews = [];
  const records = await loadCatalog("2024", rows => previews.push(rows));
  assert.deepEqual(previews, [[papers[1]]]);
  assert.deepEqual(records.map(recordKey), ["article-2", "pmid:81", "doi:10.1234/demo"]);
  const stats = summarize(records);
  assert.equal(stats.counts.get("preprint"), 1);
  assert.equal(stats.journals, 2);
  assert.equal(stats.latest, "2025-03");
  assert.deepEqual(stats.index, [{ year: "2024", count: 1 }, { year: "2025", count: 2 }]);
});

test("missing year falls back to complete export and total failure propagates", async t => {
  t.mock.method(console, "warn", () => {});
  const responses = { "data/index.json": [{ year: "2024" }, { year: "2025" }], "data/2025.json": [papers[0]], "data.json": papers };
  t.mock.method(globalThis, "fetch", async path => responses[path] ? Response.json(responses[path]) : new Response("", { status: 404 }));
  assert.deepEqual(await loadCatalog("", () => {}), papers);
  delete responses["data.json"];
  await assert.rejects(loadCatalog("", () => {}), /404/);
});

test("all views retain study fields, journal metrics and links; full table has 12 columns", () => {
  for (const view of ["table", "card", "full"]) {
    const html = renderRecords(papers, readQuery("", view), new Set());
    for (const value of ["Data &amp; Methods", "中文摘要", "创新点", "局限", "研究对象", "疾病", "样本量", "IF 10", "Q1", "CAS 1", "预印本", "PMID 81", "10.1234/demo"]) {
      assert.ok(html.includes(value), view + " " + value);
    }
    if (view === "full") assert.equal(html.match(/<th scope/g).length, 12);
  }
  assert.match(renderPages(4, 10), /data-page="4"[^>]+aria-current="page"/);
});

test("article text is escaped before markup is inserted and highlighting handles literal symbols", () => {
  const record = { ...papers[0], title: "<x> + &", url: "javascript:invalid" };
  const html = renderRecords([record], readQuery("q=%2B", "table"), new Set());
  assert.match(html, /&lt;x&gt; <mark>\+<\/mark> &amp;/);
  assert.equal(paperLink(record), "https://pubmed.ncbi.nlm.nih.gov/81/");
});

test("static modules, styles, images and links to both entries resolve locally", () => {
  const root = new URL("../web/", import.meta.url);
  const html = readFileSync(new URL("index.html", root), "utf8");
  for (const [, path] of html.matchAll(/(?:href|src)="((?:static\/|png\/|classic\.html)[^"#]*)/g)) {
    assert.ok(readFileSync(new URL(path, root)).length, path);
  }
  assert.match(html, /classic\.html/);
  const deployment = readFileSync(new URL("../scripts/publish.py", import.meta.url), "utf8");
  for (const path of ["web/index.html", "web/static", "web/classic.html"]) assert.ok(deployment.includes(path));
});
