import { number, paperLink, recordKey, sourceOf, sources, types } from "./catalog.js";

export const icon = name => `<svg class="icon" aria-hidden="true"><use href="static/icons.svg#${name}"/></svg>`;
export const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[char]);

function highlight(query) {
  if (!query) return esc;
  const pattern = new RegExp("(" + query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ")", "gi");
  return text => String(text ?? "").split(pattern).map((part, i) =>
    i % 2 ? `<mark>${esc(part)}</mark>` : esc(part)
  ).join("");
}

const fields = [
  ["summary_zh", "中文摘要"], ["innovation", "创新点"], ["limitation", "局限"],
  ["study_object", "研究对象"], ["disease", "疾病"], ["sample_size", "样本量"],
];
const sourceNames = {
  pubmed: "PubMed", europepmc: "Europe PMC", openalex: "OpenAlex",
  biorxiv: "bioRxiv", medrxiv: "medRxiv",
};

function metrics(r) {
  const values = [];
  if (r.journal_if) values.push(`<b>IF ${esc(r.journal_if)}</b>`);
  if (r.journal_jcr) values.push(`<span title="JCR 分区">${esc(r.journal_jcr)}</span>`);
  if (r.journal_cas) values.push(`<span title="中科院分区">CAS ${esc(r.journal_cas)}</span>`);
  const high = r.journal_jcr === "Q1" && parseFloat(r.journal_if) > 10;
  return values.length ? `<div class="metrics${high ? " high" : ""}">${values.join("")}</div>` : "";
}

function external(url, content, title = "") {
  return url ? `<a href="${esc(url)}" target="_blank" rel="noopener" title="${esc(title)}">${content}</a>` : content;
}

export function saveButton(active) {
  const label = active ? "取消收藏" : "收藏文献";
  return `<button class="icon-btn save" aria-pressed="${active}" title="${label}" aria-label="${label}">${icon("bookmark")}</button>`;
}

function heading(label, key, state) {
  if (!key) return `<th scope="col">${label}</th>`;
  const active = key === state.sort;
  const direction = state.dir === "asc" ? "ascending" : "descending";
  return `<th scope="col" aria-sort="${active ? direction : "none"}">
    <button data-sort="${key}">${label}${icon(active ? "up" : "sort")}</button></th>`;
}

function renderRecord(r, i, view, isSaved, text) {
  const src = sourceOf(r);
  const link = paperLink(r);
  const idLink = r.pmid ? external("https://pubmed.ncbi.nlm.nih.gov/" + r.pmid + "/", "PMID " + text(r.pmid))
    : r.doi ? external("https://doi.org/" + r.doi, "DOI " + icon("ext"), r.doi) : sources[src];
  const type = `<span class="badge type-${types.indexOf(r.article_type)}">${esc(r.article_type || "其他")}</span>`;
  const preprint = r.is_preprint ? '<span class="badge preprint">预印本</span>' : "";
  const age = Date.now() - Date.parse(r.pub_date);
  const fresh = age >= 0 && age <= 7 * 86400000 ? '<span class="fresh" title="近 7 天发表">NEW</span>' : "";
  const date = `<time>${esc(r.pub_date) || "—"}</time>`;
  const journal = `<span class="journal" title="${esc(r.journal)}"><i class="dot ${src}" title="${sources[src]}"></i>${text(r.journal) || "—"}</span>`;
  const title = `<div class="paper-title">${external(link, text(r.title), r.title)}</div>`;
  const value = key => !r[key] || r[key] === "（待生成）" ? '<span class="pending">AI 待生成</span>' : text(r[key]);
  function detailValue(key) {
    if (!["innovation", "limitation"].includes(key) || !r[key]?.includes(" | ")) return value(key);
    return `<ul>${r[key].split(" | ").map(point => `<li>${text(point)}</li>`).join("")}</ul>`;
  }
  const actions = `<div class="actions">${saveButton(isSaved)}
    <button class="icon-btn expand" title="展开详情" aria-label="展开详情" aria-controls="paper-${i}" aria-expanded="false">${icon("down")}</button></div>`;
  const origin = sourceNames[r.source] || r.source || sources[src];
  const details = `<div class="paper-details">
    <dl>
      <div><dt>作者</dt><dd>${text(r.authors) || "—"}</dd></div>
      <div><dt>来源</dt><dd>${text(r.journal)}${origin !== r.journal ? "　" + esc(origin) : ""}
        ${r.pmid ? "　" + idLink : ""}
        ${r.doi ? "　" + external("https://doi.org/" + r.doi, "DOI " + text(r.doi)) : ""}</dd></div>
      ${fields.map(([key, label]) => `<div><dt>${label}</dt><dd>${detailValue(key)}</dd></div>`).join("")}
    </dl>
    <p>AI 自动整理，请核对原文。${link ? external(link, "查看原文 " + icon("ext")) : ""}</p>
  </div>`;
  if (view === "card") {
    return `<article class="paper-card" data-row="${i}">
      <div class="card-meta">${date}${fresh}${type}${preprint}${actions}</div>
      ${title}
      <div class="card-source">${journal}${metrics(r)}${idLink}</div>
      <div class="card-summary">${fields.slice(0, 3).map(([key, label]) =>
        `<p><b>${label}</b>${value(key)}</p>`).join("")}</div>
      <div id="paper-${i}" hidden>${details}</div>
    </article>`;
  }
  const cells = view === "full" ? `
      <td>${date}${fresh}</td>
      <td>${title}<div class="meta">${preprint}${actions}</div></td>
      <td>${idLink}</td><td>${journal}</td><td>${metrics(r) || "—"}</td><td>${type}</td>
      ${fields.map(([key]) => `<td><div class="excerpt">${value(key)}</div></td>`).join("")}` : `
      <td>${title}<div class="meta">${type}${preprint}${idLink}</div></td>
      <td>${journal}${metrics(r)}</td>
      <td><div class="excerpt">${value("summary_zh")}</div></td>
      <td>${date}${fresh}</td>
      <td>${actions}</td>`;
  return `<tr data-row="${i}">${cells}</tr>
    <tr id="paper-${i}" hidden><td colspan="${view === "full" ? 12 : 5}">${details}</td></tr>`;
}

export function renderRecords(page, state, saved) {
  const text = highlight(state.q);
  const body = page.map((r, i) => renderRecord(r, i, state.view, saved.has(recordKey(r)), text)).join("");
  if (state.view === "card") return `<div class="card-grid">${body}</div>`;
  const full = state.view === "full";
  const columns = full ? [
    ["发表日期", "pub_date"], ["文献标题"], ["PMID", "pmid"], ["期刊"], ["期刊指标", "journal_if"],
    ["类型", "article_type"], ...fields.map(([, label]) => [label]),
  ] : [["文献标题"], ["期刊与指标", "journal_if"], ["中文摘要"], ["发表日期", "pub_date"], ["操作"]];
  const head = columns.map(([label, key]) => heading(label, key, state)).join("");
  const hint = full ? '<p class="scroll-hint">完整表格共 12 列，可左右滑动查看。点击行可展开详情。</p>' : "";
  return `${hint}<div class="table-wrap ${full ? "full" : "compact"}">
    <table aria-label="文献列表"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>
  </div>`;
}

export function renderPages(page, pages) {
  if (pages <= 1) return "";
  const button = (n, label, name) => `<button data-page="${n}" aria-label="${name}"
    ${n === page ? 'aria-current="page"' : ""} ${n < 1 || n > pages ? "disabled" : ""}>${label}</button>`;
  const parts = [button(page - 1, "‹", "上一页")];
  for (let n = 1; n <= pages; n++) {
    if (pages <= 7 || n === 1 || n === pages || Math.abs(n - page) <= 1) {
      parts.push(button(n, number(n), `第 ${n} 页`));
    } else if (Math.abs(n - page) === 2) parts.push("<span>…</span>");
  }
  parts.push(button(page + 1, "›", "下一页"));
  return parts.join("");
}
