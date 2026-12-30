const $ = selector => document.querySelector(selector);

function themeControl() {
  const media = matchMedia("(prefers-color-scheme: dark)");
  const button = $("#theme");
  let manual;
  try { manual = localStorage.getItem("meta-seubiomed:theme"); } catch { /* System default */ }
  function sync() {
    const dark = manual ? manual === "dark" : media.matches;
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    button.title = dark ? "切换浅色模式" : "切换深色模式";
    button.setAttribute("aria-label", button.title);
  }
  sync();
  media.addEventListener("change", sync);
  button.addEventListener("click", () => {
    manual = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    sync();
    try { localStorage.setItem("meta-seubiomed:theme", manual); } catch { /* Session only */ }
  });
}

async function loadLog() {
  const log = $("#memoryContent");
  try {
    const response = await fetch("logs/daily.log", { cache: "no-cache" });
    if (!response.ok) throw new Error("未找到日志");
    log.textContent = (await response.text()).trim() || "暂无爬取记录。";
  } catch {
    log.textContent = "暂无可用的爬取日志。";
  }
}

export function initShell() {
  themeControl();
  const small = matchMedia("(max-width: 600px)");
  const input = $("#searchInput");
  const description = input.placeholder;
  const resizeSearch = () => { input.placeholder = small.matches ? "标题、摘要、疾病或期刊…" : description; };
  resizeSearch();
  small.addEventListener("change", resizeSearch);
  const menu = $("#menu");
  const nav = $("#nav");
  function toggleMenu(open) {
    menu.setAttribute("aria-expanded", open);
    nav.classList.toggle("open", open);
  }
  document.addEventListener("click", e => {
    toggleMenu(!!e.target.closest("#menu") && !nav.classList.contains("open"));
    if (e.target.closest('a[href="#memorySection"]')) $("#memorySection").open = true;
  });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && nav.classList.contains("open")) {
      toggleMenu(false);
      menu.focus();
    }
  });
  for (const button of document.querySelectorAll("[data-dialog]")) {
    const dialog = document.getElementById(button.dataset.dialog);
    button.addEventListener("click", () => dialog.showModal());
    dialog.querySelector(".close-dialog").addEventListener("click", () => dialog.close());
    dialog.addEventListener("click", e => {
      if (e.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      if (e.clientX < rect.left || e.clientX > rect.right ||
          e.clientY < rect.top || e.clientY > rect.bottom) dialog.close();
    });
  }
  if (location.hash === "#memorySection") $("#memorySection").open = true;
  loadLog();
  const back = $("#backTop");
  window.addEventListener("scroll", () => { back.hidden = scrollY < innerHeight; }, { passive: true });
  back.addEventListener("click", () => window.scrollTo({ top: 0 }));
}

export function initFiltersPanel() {
  const panel = $("#filters");
  const open = $("#openFilters");
  function toggle(active) {
    document.body.classList.toggle("filtering", active);
    open.setAttribute("aria-expanded", active);
    for (const el of document.querySelectorAll(".results, .site-header, .hero, #memorySection, #visitors, footer, #backTop")) {
      el.inert = active;
    }
    if (active) $("#closeFilters").focus();
    else open.focus({ preventScroll: true });
  }
  open.addEventListener("click", () => toggle(true));
  for (const el of document.querySelectorAll("#closeFilters, #applyFilters, .backdrop")) {
    el.addEventListener("click", () => toggle(false));
  }
  panel.addEventListener("keydown", e => {
    if (e.key === "Escape" && document.body.classList.contains("filtering")) toggle(false);
  });
  matchMedia("(max-width: 1000px)").addEventListener("change", () => toggle(false));
}
