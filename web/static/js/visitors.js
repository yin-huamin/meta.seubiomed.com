let svg = document.getElementById('worldMap');
let NS = 'http://www.w3.org/2000/svg';
let map = document.getElementById('visitorMap');
let tooltip = document.getElementById('mapTooltip');
let note = document.getElementById('mapNote');
let tabs = document.getElementById('visitorTabs');
let data = null, currentWindow = '30d', activeCountry = '';
let regionNames = null;
try {
  if (window.Intl && Intl.DisplayNames) {
    regionNames = new Intl.DisplayNames(['zh-CN'], { type: 'region' });
  }
} catch (e) {}

function countryName(code) {
  if (!code) return '未知';
  try { return regionNames ? regionNames.of(code) : code; } catch (e) { return code; }
}
function escText(s) {
  return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
  });
}
function proj(lon, lat) {
  return [(lon + 180) / 360 * 1000, (90 - lat) / 180 * 500];
}
function windowLabel(key) {
  return { '7d': '近7天', '30d': '近30天', '90d': '近90天', 'all': '全部记录' }[key] || key;
}
function currentData() {
  if (!data) return { points: [], countries: [], total: 0 };
  return (data.windows && data.windows[currentWindow]) || data;
}
function removeDots() {
  svg.querySelectorAll('.wm-dot,.wm-pulse,.wm-core').forEach(function (n) { n.remove(); });
}
function moveTip(ev) {
  let rect = map.getBoundingClientRect();
  const dot = ev.currentTarget.getBoundingClientRect();
  let x = (ev.clientX ?? dot.right) - rect.left + 12;
  let y = (ev.clientY ?? dot.top) - rect.top + 12;
  tooltip.style.left = Math.min(x, Math.max(8, rect.width - 190)) + 'px';
  tooltip.style.top = Math.min(y, rect.height - 34) + 'px';
}
function showTip(ev) {
  let c = ev.currentTarget;
  let city = c.dataset.city || '';
  let code = c.dataset.country || '';
  let count = parseInt(c.dataset.count || '0', 10);
  tooltip.textContent = (city ? city + ' · ' : '') + countryName(code) +
    ' · ' + count.toLocaleString() + ' 次';
  tooltip.hidden = false;
  moveTip(ev);
}
function hideTip() { tooltip.hidden = true; }
function applyCountryFilter() {
  svg.querySelectorAll('.wm-dot').forEach(function (c) {
    let on = !activeCountry || c.dataset.country === activeCountry;
    c.classList.toggle('dim', !on);
    c.classList.toggle('active', !!activeCountry && on);
  });
}
function toggleCountry(code) {
  activeCountry = (activeCountry === code) ? '' : code;
  applyCountryFilter();
  renderCountries();
}
function renderMap() {
  removeDots();
  let d = currentData();
  let pts = d.points || [];
  let max = pts.reduce(function (m, p) { return Math.max(m, p.count); }, 1);
  let frag = document.createDocumentFragment();
  pts.forEach(function (p) {
    let xy = proj(p.lon, p.lat);
    let r = 2.4 + Math.sqrt(p.count / max) * 9;
    let intensity = 0.35 + 0.55 * Math.sqrt(p.count / max);
    let c = document.createElementNS(NS, 'circle');
    c.setAttribute('cx', xy[0].toFixed(1));
    c.setAttribute('cy', xy[1].toFixed(1));
    c.setAttribute('r', r.toFixed(2));
    c.setAttribute('class', 'wm-dot');
    c.style.fill = 'rgba(94,234,212,' + intensity.toFixed(2) + ')';
    c.setAttribute('tabindex', '0');
    c.setAttribute('role', 'button');
    c.dataset.country = p.country || '';
    c.dataset.city = p.city || '';
    c.dataset.count = p.count;
    c.setAttribute('aria-label', (p.city || '') + ' ' + countryName(p.country) + ' ' + p.count + ' 次访问');
    c.addEventListener('mouseenter', showTip);
    c.addEventListener('mousemove', moveTip);
    c.addEventListener('mouseleave', hideTip);
    c.addEventListener('focus', showTip);
    c.addEventListener('blur', hideTip);
    c.addEventListener('keydown', ev => {
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        toggleCountry(p.country);
      }
    });
    c.addEventListener('click', function () { toggleCountry(p.country); });
    frag.appendChild(c);
  });
  svg.appendChild(frag);
  applyCountryFilter();
  note.textContent = pts.length
    ? windowLabel(currentWindow) + ' · ' + (d.total || 0).toLocaleString() + ' 次访问' +
      (data.source === 'sample' ? '（示例数据）' : '')
    : windowLabel(currentWindow) + ' · 暂无数据';
}
function renderCountries() {
  let d = currentData();
  let list = document.getElementById('countryList');
  let cs = d.countries || [];
  let max = cs.reduce(function (m, c) { return Math.max(m, c.count); }, 1);
  if (!cs.length) {
    list.innerHTML = '<div class="rank-empty">暂无数据</div>';
  } else {
    list.innerHTML = cs.slice(0, 8).map(function (c) {
      return '<button type="button" class="rank-row' +
        (activeCountry === c.code ? ' active' : '') + '" data-code="' + escText(c.code) + '">' +
        '<span class="rank-code">' + escText(countryName(c.code)) + '</span>' +
        '<span class="rank-bar"><i style="width:' + (c.count / max * 100).toFixed(1) + '%"></i></span>' +
        '<span class="rank-count">' + c.count.toLocaleString() + '</span>' +
        '</button>';
    }).join('');
    list.querySelectorAll('.rank-row').forEach(function (b) {
      b.addEventListener('click', function () { toggleCountry(b.dataset.code); });
    });
  }
  document.getElementById('visitCountries').textContent = cs.length;
  document.getElementById('visitTotal').textContent = (d.total || 0).toLocaleString();
}
function renderTrend() {
  let daily = data?.daily || [];
  let n = currentWindow === '7d' ? 7 : (currentWindow === '30d' ? 30 : 90);
  let slice = currentWindow === 'all' ? daily : daily.slice(-n);
  let max = slice.reduce(function (m, x) { return Math.max(m, x.total); }, 1);
  let labelEvery = slice.length <= 7 ? 1 : (slice.length <= 30 ? 5 : 15);
  document.getElementById('trendRange').textContent = windowLabel(currentWindow);
  document.getElementById('trendBars').innerHTML = slice.map(function (x, i) {
    let h = Math.max(2, Math.round(x.total / max * 100));
    let label = (i % labelEvery === 0 || i === slice.length - 1) ? x.date.slice(5) : '';
    return '<span class="trend-bar" title="' + x.date + '：' + x.total + ' 次访问">' +
      '<i style="height:' + h + '%"></i><span>' + label + '</span></span>';
  }).join('');
}
function renderAll() {
  renderMap();
  renderCountries();
  renderTrend();
}
function setWindow(key) {
  currentWindow = key;
  activeCountry = '';
  if (tabs) tabs.querySelectorAll('button').forEach(function (b) {
    b.classList.toggle('active', b.dataset.window === key);
    b.setAttribute('aria-pressed', b.dataset.window === key);
  });
  renderAll();
}
function fallback() {
  removeDots();
  note.textContent = '暂无访客数据';
}
if (tabs) {
  tabs.addEventListener('click', function (ev) {
    let b = ev.target.closest('button[data-window]');
    if (data && b) setWindow(b.dataset.window);
  });
}
fetch('visitors.json', { cache: 'no-cache' })
  .then(function (r) { return r.ok ? r.json() : Promise.reject(); })
  .then(function (d) {
    data = d;
    if (!data.windows) {
      data.windows = {
        all: { total: data.total || 0, points: data.points || [],
               countries: data.countries || [], days: null }
      };
    }
    let keys = Object.keys(data.windows);
    tabs.querySelectorAll('button').forEach(b => { b.disabled = !data.windows[b.dataset.window]; });
    setWindow(data.windows['30d'] ? '30d' : (keys[0] || 'all'));
  })
  .catch(function () { fallback(); });
