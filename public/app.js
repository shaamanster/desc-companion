(function () {
  'use strict';
  var KEY = 'desk-companion-v1', MIN = 60000;
  var defaults = { version: 1, mode: 'timer', task: '', duration: 25 * MIN,
    timer: { running: false, end: 0, remaining: 25 * MIN, finished: false },
    watch: { running: false, started: 0, elapsed: 0 },
    settings: { workStart: '09:00', workEnd: '18:00', sound: true, dim: false, burn: true, breakInterval: 0, waterInterval: 0, moveInterval: 0 },
    reminders: { breakInterval: 0, waterInterval: 0, moveInterval: 0 } };
  var state = JSON.parse(JSON.stringify(defaults)), audio = null, storageOK = true;
  var dayEndObserved = 0;
  var offset = 0, clockSet = false, connected = false, busy = false, queue = [], taskEditing = false, taskDelay = null, revision = -1;
  function nowTime() { return Date.now() + offset; }
  var reminderNames = { breakInterval: 'Час зробити перерву', waterInterval: 'Час випити води', moveInterval: 'Час трохи порухатись' };
  function el(id) { return document.getElementById(id); }
  function finite(n) { return typeof n === 'number' && isFinite(n); }
  function timeOK(s) { return typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s); }
  try {
    var saved = JSON.parse(localStorage.getItem(KEY));
    if (saved && saved.version === 1) {
      if (finite(saved.clockOffset)) { offset = saved.clockOffset; }
      if (finite(saved.lastDayAlarm)) { state.lastDayAlarm = saved.lastDayAlarm; }
      if (saved.mode === 'timer' || saved.mode === 'watch') { state.mode = saved.mode; }
      if (typeof saved.task === 'string') { state.task = saved.task.slice(0, 180); }
      if (finite(saved.duration) && saved.duration >= MIN && saved.duration <= 1440 * MIN) { state.duration = saved.duration; }
      var t = saved.timer, w = saved.watch, s = saved.settings || {}, r = saved.reminders || {};
      if (t && finite(t.end) && finite(t.remaining) && t.remaining >= 0 && t.remaining <= 1440 * MIN) { state.timer = { running: t.running === true && t.end > 0, end: t.end, remaining: t.remaining, finished: t.finished === true }; }
      if (w && finite(w.started) && finite(w.elapsed) && w.elapsed >= 0) { state.watch = { running: w.running === true && w.started > 0, started: w.started, elapsed: w.elapsed }; }
      if (timeOK(s.workStart)) { state.settings.workStart = s.workStart; }
      if (timeOK(s.workEnd)) { state.settings.workEnd = s.workEnd; }
      ['sound', 'dim', 'burn'].forEach(function (k) { if (typeof s[k] === 'boolean') { state.settings[k] = s[k]; } });
      Object.keys(reminderNames).forEach(function (k) {
        if (finite(s[k]) && s[k] >= 0 && s[k] <= 1440) { state.settings[k] = Math.floor(s[k]); }
        if (finite(r[k]) && r[k] > 0) { state.reminders[k] = r[k]; }
      });
    }
  } catch (ignore) { storageOK = false; }
  function save() {
    state.clockOffset = offset;
    try { localStorage.setItem(KEY, JSON.stringify(state)); storageOK = true; }
    catch (ignore) { storageOK = false; }
    el('storageWarning').hidden = storageOK;
  }
  function text(id, value) { var e = el(id); if (e.textContent !== value) { e.textContent = value; } }
  function pad(n) { return n < 10 ? '0' + n : String(n); }
  function format(ms, countDown) {
    var secs = Math.max(0, countDown ? Math.ceil(ms / 1000) : Math.floor(ms / 1000));
    var hours = Math.floor(secs / 3600);
    return (hours ? hours + ':' : '') + pad(Math.floor(secs / 60) % 60) + ':' + pad(secs % 60);
  }
  function unlockAudio() {
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!audio && AC) { audio = new AC(); }
      if (audio && audio.state === 'suspended') { audio.resume(); }
    } catch (ignore) { audio = null; }
  }
  function beep(count) {
    if (!state.settings.sound || !audio) { return; }
    try {
      var tones = count === 3 ? [0, 0.4, 0.8] : [0];
      tones.forEach(function (offset) {
        var osc = audio.createOscillator(), gain = audio.createGain(), at = audio.currentTime + offset;
        osc.type = 'sine'; osc.frequency.value = 660; gain.gain.setValueAtTime(0, at);
        gain.gain.linearRampToValueAtTime(0.05, at + 0.02); gain.gain.linearRampToValueAtTime(0, at + 0.25);
        osc.connect(gain); gain.connect(audio.destination); osc.start(at); osc.stop(at + 0.3);
        osc.onended = function () { osc.disconnect(); gain.disconnect(); };
      });
    } catch (ignore) {}
  }
  document.addEventListener('click', unlockAudio, true);
  function notify(messages, tones) { text('alertText', messages.join(' · ')); el('alert').hidden = false; beep(tones); }
  function remaining(now) { return state.timer.running ? Math.max(0, state.timer.end - now) : state.timer.remaining; }
  function elapsed(now) { return state.watch.elapsed + (state.watch.running ? Math.max(0, now - state.watch.started) : 0); }
  function sector(ratio) {
    if (ratio >= 0.99999) { return 'M120 10 A110 110 0 1 1 119.99 10 L120 120 Z'; }
    if (ratio <= 0) { return ''; }
    var a = ratio * 2 * Math.PI - Math.PI / 2;
    return 'M120 120 L120 10 A110 110 0 ' + (ratio > 0.5 ? '1' : '0') + ' 1 ' + (120 + 110 * Math.cos(a)) + ' ' + (120 + 110 * Math.sin(a)) + ' Z';
  }
  function timerColor(ratio) {
    var a = ratio >= 0.5 ? [160, 112, 56] : [154, 79, 75];
    var b = ratio >= 0.5 ? [82, 126, 101] : [160, 112, 56];
    var mix = ratio >= 0.5 ? (ratio - 0.5) * 2 : ratio * 2;
    return 'rgb(' + a.map(function (v, i) { return Math.round(v + (b[i] - v) * mix); }).join(',') + ')';
  }
  function workday(now) {
    if (dayEndObserved && now >= dayEndObserved && now - dayEndObserved < MIN && state.lastDayAlarm !== dayEndObserved) {
      state.lastDayAlarm = dayEndObserved; save(); notify(['Робочий день завершено'], 3);
    }
    var d = new Date(now), a = state.settings.workStart.split(':'), b = state.settings.workEnd.split(':');
    var start = new Date(d.getFullYear(), d.getMonth(), d.getDate(), +a[0], +a[1]).getTime();
    var end = new Date(d.getFullYear(), d.getMonth(), d.getDate(), +b[0], +b[1]).getTime();
    if (end === start) { text('dayRemaining', 'Вкажіть різний початок і кінець дня'); text('dayPercent', '—'); el('dayBar').style.width = '0%'; el('dayProgress').setAttribute('aria-valuenow', '0'); return; }
    if (end < start) {
      if (now < end) { start = new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1, +a[0], +a[1]).getTime(); }
      else { end = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, +b[0], +b[1]).getTime(); }
    }
    dayEndObserved = end;
    var percent = Math.max(0, Math.min(100, (now - start) / (end - start) * 100));
    el('dayBar').style.width = percent.toFixed(1) + '%'; el('dayProgress').setAttribute('aria-valuenow', Math.round(percent));
    text('dayPercent', Math.floor(percent) + '%');
    text('dayRemaining', now < start ? 'До початку: ' + format(start - now, true) : now >= end ? 'Робочий день завершено' : 'До завершення: ' + format(end - now, true));
  }
  function render(now) {
    var d = new Date(), days = ['Неділя', 'Понеділок', 'Вівторок', 'Середа', 'Четвер', 'П’ятниця', 'Субота'];
    var months = ['січня', 'лютого', 'березня', 'квітня', 'травня', 'червня', 'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня'];
    text('clock', pad(d.getHours()) + ':' + pad(d.getMinutes())); text('date', days[d.getDay()] + ', ' + d.getDate() + ' ' + months[d.getMonth()]);
    var timer = state.mode === 'timer', running = timer ? state.timer.running : state.watch.running;
    var ms = timer ? remaining(now) : elapsed(now), ratio = timer ? Math.max(0, Math.min(1, ms / state.duration)) : 1;
    text('remaining', format(ms, timer)); text('status', timer ? state.timer.finished ? 'Час завершився' : running ? 'Час для фокусу' : ms === state.duration ? 'Торкніться для старту' : 'Пауза' : running ? 'Поточна сесія' : ms ? 'Сесію призупинено' : 'Готовий до роботи');
    el('sector').setAttribute('d', sector(ratio));
    el('sector').setAttribute('fill', !timer ? '#486b7a' : timerColor(ratio));
    el('dialButton').setAttribute('aria-label', running ? 'Пауза' : timer && state.timer.finished ? 'Запустити 25 хвилин' : 'Запустити або продовжити таймер');
    text('start', running ? 'Пауза' : (timer ? state.timer.finished ? 'Знову' : ms < state.duration ? 'Продовжити' : 'Старт' : ms > 0 ? 'Продовжити' : 'Старт'));
    el('timerMode').setAttribute('aria-pressed', String(timer)); el('watchMode').setAttribute('aria-pressed', String(!timer));
    document.body.className = (state.settings.dim ? 'dim ' : '') + (timer && state.timer.finished ? 'finished' : '');
    el('dim').setAttribute('aria-pressed', String(state.settings.dim));
    if (state.settings.burn) { var shifts = [[0,0],[3,2],[-3,2],[2,-3],[-2,-3]], shift = shifts[Math.floor(now / MIN) % shifts.length]; el('dashboard').style.transform = 'translate(' + shift[0] + 'px,' + shift[1] + 'px)'; }
    else { el('dashboard').style.transform = ''; }
    workday(Date.now());
  }
  function tick() {
    var now = nowTime(), changed = false, messages = [];
    if (state.timer.running && now >= state.timer.end) {
      state.timer.running = false; state.timer.remaining = 0; state.timer.finished = true;
      changed = true; messages.push('Таймер завершився. Час перепочити.');
    }
    Object.keys(reminderNames).forEach(function (k) {
      var interval = state.settings[k] * MIN;
      if (!interval) { return; }
      if (!state.reminders[k]) { state.reminders[k] = now + interval; changed = true; }
      else if (now >= state.reminders[k]) {
        messages.push(reminderNames[k]); state.reminders[k] = now + interval; changed = true;
      }
    });
    if (changed) { save(); }
    if (messages.length) { notify(messages); }
    render(now);
  }
  function setMode(mode) { send(mode === 'timer' ? 'timerMode' : 'watchMode'); }
  function startTimer(minutes) { send('timer', 'minutes=' + minutes); }
  function toggleSession() {
    if (state.mode === 'timer' && (state.timer.finished || state.timer.remaining <= 0)) { startTimer(25); }
    else { send('toggle'); }
  }
  el('start').onclick = toggleSession;
  el('dialButton').onclick = toggleSession;
  el('reset').onclick = function () { send('reset'); };
  el('timerMode').onclick = function () { setMode('timer'); }; el('watchMode').onclick = function () { setMode('watch'); };
  var buttons = document.querySelectorAll('[data-minutes]');
  for (var i = 0; i < buttons.length; i++) { buttons[i].onclick = function () { startTimer(+this.getAttribute('data-minutes')); }; }
  el('customForm').onsubmit = function (event) { event.preventDefault(); var n = Number(el('customMinutes').value); if (isFinite(n) && n >= 1 && n <= 1440 && n === Math.floor(n)) { startTimer(n); } };
  el('task').value = state.task;
  el('task').oninput = function () {
    taskEditing = true; state.task = this.value.slice(0, 180); save();
    if (taskDelay) { window.clearTimeout(taskDelay); }
    taskDelay = window.setTimeout(function () {
      var encoded = btoa(unescape(encodeURIComponent(state.task)));
      send('task', 'task=' + encoded);
    }, 500);
  };
  el('dim').onclick = function () { state.settings.dim = !state.settings.dim; save(); tick(); };
  el('controlsToggle').onclick = function () { el('controlPanel').hidden = !el('controlPanel').hidden; this.setAttribute('aria-expanded', String(!el('controlPanel').hidden)); };
  el('settingsToggle').onclick = function () { el('settings').hidden = !el('settings').hidden; this.setAttribute('aria-expanded', String(!el('settings').hidden)); };
  ['workStart', 'workEnd', 'sound', 'burn', 'breakInterval', 'waterInterval', 'moveInterval'].forEach(function (k) {
    var input = el(k), checkbox = k === 'sound' || k === 'burn';
    if (checkbox) { input.checked = state.settings[k]; } else { input.value = state.settings[k]; }
    input.onchange = function () {
      var v = checkbox ? input.checked : input.value;
      if (k === 'workStart' || k === 'workEnd') { if (!timeOK(v)) { input.value = state.settings[k]; return; } }
      else if (!checkbox) { v = Number(v); if (!isFinite(v) || v < 0 || v > 1440 || v !== Math.floor(v)) { input.value = state.settings[k]; return; } state.reminders[k] = v ? nowTime() + v * MIN : 0; }
      state.settings[k] = v; save(); tick();
    };
  });
  el('testSound').onclick = function () { beep(); };
  el('dismiss').onclick = function () { el('alert').hidden = true; };
  document.addEventListener('visibilitychange', function () { if (!document.hidden) { tick(); if (!busy) { request(); } } });
  window.addEventListener('pageshow', tick);
  function applyShared(response) {
    var shared = response.state;
    if (!shared || !finite(response.now) || !finite(response.revision) || !shared.timer || !shared.watch) { throw new Error('state'); }
    if (!clockSet) { offset = response.now - Date.now(); clockSet = true; }
    if (response.revision < revision) { return; }
    var wasRunning = state.timer.running, oldEnd = state.timer.end;
    var completedHere = state.timer.finished && oldEnd === shared.timer.end;
    state.mode = shared.mode; state.duration = shared.duration;
    state.timer = shared.timer; state.watch = shared.watch;
    if (completedHere && state.timer.running && nowTime() >= state.timer.end) { state.timer.running = false; state.timer.remaining = 0; state.timer.finished = true; }
    // Do not overwrite text while it is being entered on this device.
    if (!taskEditing) {
      try { state.task = decodeURIComponent(escape(atob(shared.taskEncoded))); } catch (ignore) { state.task = ''; }
      if (el('task').value !== state.task) { el('task').value = state.task; }
    }
    if (shared.timer.finished && wasRunning && oldEnd === shared.timer.end && !completedHere) { notify(['Таймер завершився. Час перепочити.']); }
    if (oldEnd !== shared.timer.end || (completedHere && !state.timer.finished)) { el('alert').hidden = true; }
    if (revision !== response.revision) { revision = response.revision; save(); } tick();
  }
  function request(command, extra) {
    busy = true;
    var xhr = new XMLHttpRequest(), ended = false;
    xhr.open(command ? 'POST' : 'GET', command || !clockSet ? 'cgi-bin/state' : 'shared/state.json?_=' + Date.now(), true);
    xhr.timeout = 4000;
    if (command) { xhr.setRequestHeader('Content-Type', 'application/octet-stream'); }
    function finish(ok) {
      if (ended) { return; } ended = true; busy = false;
      connected = ok;
      text('syncStatus', ok ? 'Спільний таймер' : 'Немає зв’язку з Pi');
      if (!ok && command) { notify(['Команду не підтверджено. Перевірте зв’язок і стан таймера.']); }
      if (queue.length) { var next = queue.shift(); request(next[0], next[1]); }
    }
    xhr.onload = function () {
      try {
        if (xhr.status !== 200) { finish(false); return; }
        var response = JSON.parse(xhr.responseText);
        if (command === 'task' && response.state.taskEncoded === btoa(unescape(encodeURIComponent(state.task)))) { taskEditing = false; }
        applyShared(response); finish(true);
      } catch (ignore) { finish(false); }
    };
    xhr.onerror = xhr.ontimeout = function () { finish(false); };
    xhr.send(command ? 'command=' + command + '\n' + (extra || '') + '\n' : null);
  }
  function send(command, extra) {
    if (!connected) { notify(['Немає зв’язку з Raspberry Pi. Керування стане доступним після підключення.']); return; }
    if (busy) { queue.push([command, extra]); } else { request(command, extra); }
  }
  el('storageWarning').hidden = storageOK; tick();
  window.setInterval(tick, 1000);
  request(); window.setInterval(function () { if (!busy && !document.hidden) { request(); } }, 1000);
}());
