import { loadCatalog, number, queryPapers, readQuery, recordKey, sources, summarize, types, writeQuery } from "./catalog.js";
import { icon, renderPages, renderRecords, saveButton } from "./results.js";
import { initShell, initFiltersPanel } from "./shell.js";

const $ = selector => document.querySelector(selector);
const narrowScreen = matchMedia("(max-width: 800px)");
let defaultView = narrowScreen.matches ? "card" : "table";
let followScreen = !new URLSearchParams(location.search).has("view");
const state = readQuery(location.search, defaultView);
const search = $("#searchInput");
const year = $("#yearFilter");
const minimum = $("#ifFilter");
const order = $("#order");
const size = $("#pageSizeSelect");
const results = $("#results");
const storageKey = "meta-seubiomed:saved";
const options = { type: types, source: Object.keys(sources) };
let saved = new Set();
let records = [], page = [], loading = true, total = 0;
try {
  saved = new Set(JSON.parse(localStorage.getItem(storageKey) || "[]"));
} catch { /* Session-only storage is sufficient when persistence is unavailable. */ }

function showYears(index) {
  const years = [...index].sort((a, b) => a.year - b.year);
  year.replaceChildren(new Option("全部年份", ""));
  for (const item of [...years].reverse()) {
    year.add(new Option(`${item.year} 年 (${number(item.count)} 篇)`, item.year));
  }
  if (!years.some(item => String(item.year) === state.year)) state.year = "";
  const max = Math.max(1, ...years.map(item => item.count));
  $("#coverageBars").innerHTML = years.map(({ year, count }, i) => {
    const label = `${year} 年 · ${number(count)} 篇`;
    const tick = [0, 1, 2, 3].some(n => i === Math.round(n * (years.length - 1) / 3));
    return `<button class="cov-bar" data-year="${year}" aria-label="${label}">
      <i style="height:${Math.max(5, count / max * 100)}%"></i><span>${tick ? year : ""}</span>
    </button>`;
  }).join("");
}

function showChoices(counts) {
  for (const [key, list] of Object.entries(options)) {
    $("#" + key + "Options").innerHTML = list.map(v => {
      const label = key === "source" ? `<i class="dot ${v}"></i>${sources[v]}` : v;
      const hint = v === "journal" ? "（Europe PMC / OpenAlex）" : v === "preprint" ? "（bioRxiv / medRxiv）" : "";
      return `<label><input type="checkbox" name="${key}" value="${v}"><span>${label}</span>
        <span class="choice-count">${counts ? number(counts.get(v) || 0) : "—"}</span>
        ${hint ? `<small>${hint}</small>` : ""}</label>`;
    }).join("");
  }
}

function syncControls() {
  year.value = state.year;
  size.value = state.size;
  order.value = state.sort + ":" + state.dir;
  order.parentElement.classList.toggle("long", order.selectedIndex > 1);
  order.parentElement.classList.toggle("ascending", state.dir === "asc");
  document.querySelectorAll(".choices input").forEach(box => {
    box.checked = state[box.name].has(box.value);
  });
  document.querySelectorAll("[data-year]").forEach(b => b.setAttribute("aria-pressed", b.dataset.year === state.year));
  document.querySelectorAll("[data-view]").forEach(b => b.setAttribute("aria-pressed", b.dataset.view === state.view));
  $("#resultTitle").textContent = state.saved ? "我的收藏" : "文献列表";
  $("#allPapers").setAttribute("aria-current", state.saved ? "false" : "page");
  $("#savedPapers").setAttribute("aria-current", state.saved ? "page" : "false");
  const chip = (key, v, label) => `<button data-clear="${key}" data-value="${v}" aria-label="移除筛选 ${label}">${label}${icon("close")}</button>`;
  let chips = "";
  if (state.year) chips += chip("year", "", state.year + " 年");
  for (const key of Object.keys(options)) {
    if (state[key].size < options[key].length) {
      for (const v of state[key]) chips += chip(key, v, sources[v] || v);
    }
  }
  if (state.minimum) chips += chip("minimum", "", "IF ≥ " + state.minimum);
  $("#activeFilters").innerHTML = chips;
}

function render() {
  syncControls();
  const matches = queryPapers(records, state, saved);
  const pages = Math.ceil(matches.length / state.size);
  // A shared page may not be in the first year's partial results.
  if (!loading) state.page = Math.min(state.page, pages || 1);
  const offset = (state.page - 1) * state.size;
  page = matches.slice(offset, offset + state.size);
  $("#bgLoading").hidden = !loading;
  $("#loading").hidden = !loading || page.length > 0;
  $("#empty").hidden = loading || page.length > 0;
  const emptyShelf = state.saved && saved.size === 0;
  $("#empty p").textContent = emptyShelf ? "还没有收藏。点击文献旁的书签即可收藏到此浏览器。" : "未找到匹配的文献，请调整筛选条件或清空搜索。";
  $("#empty button").hidden = emptyShelf;
  const count = number(matches.length);
  $("#resultCount").textContent = matches.length === total ? `共 ${count} 篇` : `${count} / ${number(total)} 篇`;
  $("#applyFilters").textContent = `查看 ${count} 篇文献`;
  results.innerHTML = page.length ? renderRecords(page, state, saved) : "";
  $(".page-controls").hidden = !page.length;
  $("#pagination").innerHTML = renderPages(state.page, pages);
  if (!loading) {
    const query = writeQuery(state, defaultView);
    history.replaceState(null, "", location.pathname + (query ? "?" + query : "") + location.hash);
  }
}

function filter() {
  state.page = 1;
  const scrolledPastSearch = $("#searchForm").getBoundingClientRect().top < 0;
  render();
  if (scrolledPastSearch) $("#library").scrollIntoView();
}

function reset() {
  state.q = search.value = "";
  state.year = minimum.value = "";
  state.minimum = 0;
  state.type.clear();
  state.source.clear();
  filter();
}

function changeOrder(key) {
  state.dir = state.sort === key && state.dir === "desc" ? "asc" : "desc";
  state.sort = key;
  filter();
}

function toggleSaved(row) {
  const key = recordKey(page[row.dataset.row]);
  if (saved.has(key)) saved.delete(key);
  else saved.add(key);
  try {
    localStorage.setItem(storageKey, JSON.stringify([...saved]));
  } catch {
    $("#notice").hidden = false;
    $("#notice").textContent = "浏览器未允许本地存储，收藏仅在当前页面有效。";
  }
  if (state.saved) return render();
  row.querySelector(".save").outerHTML = saveButton(saved.has(key));
  row.querySelector(".save").focus({ preventScroll: true });
}

function bindEvents() {
  let timer;
  function runSearch() {
    clearTimeout(timer);
    state.q = search.value.trim();
    filter();
  }
  search.addEventListener("input", e => {
    clearTimeout(timer);
    if (!e.isComposing) timer = setTimeout(runSearch, 160);
  });
  $("#searchForm").addEventListener("submit", e => {
    e.preventDefault();
    runSearch();
  });
  document.addEventListener("keydown", e => {
    if (e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey && !e.target.matches("input, select, textarea") &&
        !$("dialog[open]") && !document.body.classList.contains("filtering")) {
      e.preventDefault();
      search.focus();
      search.select();
    }
  });
  year.addEventListener("change", () => { state.year = year.value; filter(); });
  minimum.addEventListener("input", () => { state.minimum = Math.max(0, minimum.valueAsNumber || 0); filter(); });
  size.addEventListener("change", () => { state.size = Number(size.value); filter(); $("#library").scrollIntoView(); });
  order.addEventListener("change", () => {
    [state.sort, state.dir] = order.value.split(":");
    filter();
  });
  $("#filters").addEventListener("change", e => {
    const box = e.target;
    if (box.type !== "checkbox") return;
    if (box.checked) state[box.name].add(box.value);
    else state[box.name].delete(box.value);
    filter();
  });
  document.querySelectorAll("[data-reset]").forEach(b => b.addEventListener("click", reset));
  $("#filters").addEventListener("click", e => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.year) {
      state.year = b.dataset.year === state.year ? "" : b.dataset.year;
      filter();
    }
    if (b.dataset.select) {
      const key = b.closest("section").querySelector("input").name;
      state[key] = new Set(b.dataset.select === "all" ? options[key] : []);
      filter();
    }
  });
  $("#activeFilters").addEventListener("click", e => {
    const b = e.target.closest("button");
    if (!b) return;
    const key = b.dataset.clear;
    if (key === "year") state.year = "";
    else if (key === "minimum") { state.minimum = 0; minimum.value = ""; }
    else state[key].delete(b.dataset.value);
    filter();
  });
  narrowScreen.addEventListener("change", () => {
    defaultView = narrowScreen.matches ? "card" : "table";
    if (followScreen) state.view = defaultView;
    render();
  });
  $("#viewToggle").addEventListener("click", e => {
    const b = e.target.closest("[data-view]");
    if (b) {
      followScreen = false;
      state.view = b.dataset.view;
      render();
    }
  });
  $("#pagination").addEventListener("click", e => {
    if (!e.target.dataset.page) return;
    state.page = Number(e.target.dataset.page);
    render();
    $("#library").scrollIntoView();
  });
  for (const id of ["allPapers", "savedPapers"]) {
    $("#" + id).addEventListener("click", () => {
      state.saved = id === "savedPapers";
      reset();
    });
  }
  results.addEventListener("click", e => {
    if (e.target.closest("a")) return;
    const sort = e.target.closest("[data-sort]");
    if (sort) return changeOrder(sort.dataset.sort);
    const row = e.target.closest("[data-row]");
    if (!row || e.target.closest(".paper-details")) return;
    if (e.target.closest(".save")) return toggleSaved(row);
    if (!e.target.closest("button") && window.getSelection().toString()) return;
    const button = row.querySelector(".expand");
    const detail = document.getElementById(button.getAttribute("aria-controls"));
    detail.hidden = !detail.hidden;
    button.setAttribute("aria-expanded", !detail.hidden);
    button.title = detail.hidden ? "展开详情" : "收起详情";
    button.setAttribute("aria-label", button.title);
    row.classList.toggle("expanded", !detail.hidden);
  });
}

async function start() {
  search.value = state.q;
  minimum.value = state.minimum || "";
  showChoices();
  syncControls();
  bindEvents();
  try {
    records = await loadCatalog(state.year, (initial, index) => {
      total = index.reduce((sum, entry) => sum + entry.count, 0);
      $("#statTotal").textContent = number(total);
      $("#statYears").textContent = index.length;
      showYears(index);
      records = initial;
      render();
    });
    const { index, journals, counts, latest } = summarize(records);
    total = records.length;
    $("#statTotal").textContent = number(total);
    $("#statYears").textContent = index.length;
    $("#statJournals").textContent = number(journals);
    $("#statPreprints").textContent = number(counts.get("preprint") || 0);
    if (latest) $("#statLatest").textContent = "更新至 " + latest;
    showYears(index);
    showChoices(counts);
    loading = false;
    render();
    if (["#library", "#visitors", "#memorySection"].includes(location.hash)) $(location.hash).scrollIntoView();
  } catch (error) {
    console.error(error);
    loading = false;
    $("#loading").hidden = $("#bgLoading").hidden = true;
    $("#notice").hidden = false;
    $("#notice").innerHTML = `${records.length ? "仅加载了部分年份。" : "文献数据加载失败。"}<button class="quiet">重新加载</button>`;
    $("#notice button").onclick = () => location.reload();
  }
}

initShell();
initFiltersPanel();
start();
