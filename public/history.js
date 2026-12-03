(function () {
  'use strict';
  var lang = 'en', labels = [], result = null, offset = 0, sort = 'started', direction = 'desc';
  var summarySort = 'worked', summaryDirection = -1, sequence = 0, searchTimer = null, creating = false;
  try { if (localStorage.getItem('desk-companion-language') === 'uk') { lang = 'uk'; } } catch (ignore) {}
  function el(id) { return document.getElementById(id); }
  function t(key) { return window.DeskI18N[lang][key] || key; }
  function encode(s) { s = s.slice(0,180).replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]|[\uD800-\uDFFF]/g,function(part){return part.length===2?part:'';}); return btoa(unescape(encodeURIComponent(s))); }
  function pad(n) { return n < 10 ? '0' + n : String(n); }
  function duration(ms) { var s = Math.floor(ms / 1000); return pad(Math.floor(s / 3600)) + ':' + pad(Math.floor(s / 60) % 60) + ':' + pad(s % 60); }
  function date(ms) { var d = new Date(ms); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function clear(node) { while (node.firstChild) { node.removeChild(node.firstChild); } }
  function cell(row, value) { var td = document.createElement('td'); td.textContent = value; row.appendChild(td); return td; }
  function post(endpoint, body, done) {
    var xhr = new XMLHttpRequest(); xhr.open('POST', 'cgi-bin/' + endpoint, true); xhr.timeout = 10000;
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.onload = function () { try { if (xhr.status !== 200) { done(null); return; } done(JSON.parse(xhr.responseText)); } catch (ignore) { done(null); } };
    xhr.onerror = xhr.ontimeout = function () { done(null); }; xhr.send(body + '\n');
  }
  function renderLabels() {
    var picker = el('historyLabel'), selected = picker.value || '0'; clear(picker);
    var option = document.createElement('option'); option.value = '0'; option.textContent = t('allLabels'); picker.appendChild(option);
    labels.forEach(function (label) { var item = document.createElement('option'); item.value = String(label.id); item.textContent = label.name; picker.appendChild(item); });
    picker.value = selected;
  }
  function language() {
    document.documentElement.lang = lang; document.title = t('timeLog') + ' — Desk Companion';
    var nodes = document.querySelectorAll('[data-i18n]');
    for (var i = 0; i < nodes.length; i++) { nodes[i].textContent = t(nodes[i].getAttribute('data-i18n')); }
    el('historySearch').placeholder = t('search'); el('historySearch').setAttribute('aria-label', t('search'));
    el('labelName').placeholder = t('labelName'); el('labelName').setAttribute('aria-label', t('labelName'));
    el('historyLabel').setAttribute('aria-label', t('labels')); el('historyLanguage').setAttribute('aria-label', t('language'));
    el('historyLanguage').value = lang; renderLabels(); if (result) { render(); }
  }
  function render() {
    text('historyTotal', duration(result.total));
    var summary = result.summary.slice(), known = Object.create(null), search = el('historySearch').value.toLowerCase(), selected = Number(el('historyLabel').value);
    summary.forEach(function (row) { known[row.name.toLowerCase()] = true; });
    labels.forEach(function (label) {
      if ((!selected || selected === label.id) && label.name.toLowerCase().indexOf(search) >= 0 && !known[label.name.toLowerCase()]) { summary.push({name:label.name,worked:0,sessions:0}); }
    });
    summary.sort(function (a,b) { return summaryDirection * (summarySort === 'name' ? a.name.localeCompare(b.name) : a[summarySort] - b[summarySort]); });
    var rows = el('summaryRows'); clear(rows);
    summary.forEach(function (item) { var tr = document.createElement('tr'); cell(tr,item.name || t('unnamed')); cell(tr,duration(item.worked)); cell(tr,String(item.sessions)); rows.appendChild(tr); });
    rows = el('sessionRows'); clear(rows); el('noSessions').hidden = result.count > 0;
    result.sessions.forEach(function (item) {
      var tr = document.createElement('tr'); cell(tr,date(item.started));
      var taskCell = cell(tr,item.task || t('unnamed'));
      if (item.imported) { var note = document.createElement('small'); note.textContent = t('imported'); taskCell.appendChild(note); }
      cell(tr,item.label || '—'); cell(tr,duration(item.worked)); var statusCell = cell(tr,t(item.status)); var modeNote = document.createElement('small'); modeNote.textContent = t(item.mode === 'watch' ? 'stopwatch' : 'timer'); statusCell.appendChild(modeNote); rows.appendChild(tr);
    });
    el('previousPage').disabled = offset === 0; el('nextPage').disabled = offset + 50 >= result.count;
    text('pageInfo', (result.count ? offset + 1 : 0) + '–' + Math.min(offset + 50,result.count) + ' / ' + result.count);
  }
  function text(id,value) { el(id).textContent = value; }
  function load() {
    var current = ++sequence, from = 0, period = el('historyPeriod').value;
    if (period !== 'all') { var d = new Date(); d.setHours(0,0,0,0); if (period === 'week') { d.setDate(d.getDate() - 6); } from = d.getTime(); }
    text('historyMessage',t('loading'));
    var body = 'command=history\nsearch=' + encode(el('historySearch').value) + '\nlabel=' + (el('historyLabel').value || '0') + '\nfrom=' + from + '\noffset=' + offset + '\nsort=' + sort + '\ndirection=' + direction;
    post('history',body,function (data) {
      if (current !== sequence) { return; }
      if (!data) { text('historyMessage',t('loadFailed')); return; }
      result = data; text('historyMessage',''); render();
    });
  }
  function loadLabels() {
    var xhr = new XMLHttpRequest(); xhr.open('GET','cgi-bin/labels',true); xhr.timeout = 10000;
    xhr.onload = function () { try { if (xhr.status === 200) { labels = JSON.parse(xhr.responseText).labels; renderLabels(); if (result) { render(); } } } catch (ignore) {} };
    xhr.send();
  }
  el('historyLanguage').onchange = function () { lang = this.value === 'uk' ? 'uk' : 'en'; try { localStorage.setItem('desk-companion-language',lang); } catch (ignore) {} language(); load(); };
  el('historySearch').oninput = function () { offset = 0; if (searchTimer) { clearTimeout(searchTimer); } searchTimer = setTimeout(load,300); };
  el('historyPeriod').onchange = el('historyLabel').onchange = function () { offset = 0; load(); };
  el('historyRefresh').onclick = function () { loadLabels(); load(); };
  el('previousPage').onclick = function () { offset = Math.max(0,offset - 50); load(); };
  el('nextPage').onclick = function () { offset += 50; load(); };
  var buttons = document.querySelectorAll('[data-sort]');
  for (var i = 0; i < buttons.length; i++) { buttons[i].onclick = function () {
    var column = this.getAttribute('data-sort'); direction = sort === column && direction === 'desc' ? 'asc' : 'desc'; sort = column; offset = 0;
    for (var j = 0; j < buttons.length; j++) { buttons[j].parentNode.removeAttribute('aria-sort'); }
    this.parentNode.setAttribute('aria-sort',direction === 'asc' ? 'ascending' : 'descending'); load();
  }; }
  var summaryButtons = document.querySelectorAll('[data-summary-sort]');
  for (i = 0; i < summaryButtons.length; i++) { summaryButtons[i].onclick = function () { var key = this.getAttribute('data-summary-sort'); summaryDirection = summarySort === key ? -summaryDirection : (key === 'name' ? 1 : -1); summarySort = key; if (result) { render(); } }; }
  el('labelForm').onsubmit = function (event) {
    event.preventDefault(); if (creating) { return; }
    var name = el('labelName').value.replace(/^\s+|\s+$/g,''); if (!name) { return; }
    creating = true; text('labelMessage',t('loading'));
    post('labels','command=labelCreate\nname=' + encode(name),function(data) { creating = false; if (!data) { text('labelMessage',t('labelError')); return; } labels = data.labels; el('labelName').value=''; text('labelMessage',t('labelReady')); renderLabels(); load(); });
  };
  language(); loadLabels(); load();
  window.setInterval(function () { if (!document.hidden && !creating) { load(); } },5000);
  document.addEventListener('visibilitychange',function () { if (!document.hidden) { loadLabels(); load(); } });
}());
