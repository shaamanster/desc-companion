/* Development-only tests. No dependencies outside Node's standard library. */
var fs = require('fs'), vm = require('vm'), assert = require('assert');
var source = fs.readFileSync('public/app.js', 'utf8');
var translations = fs.readFileSync('public/i18n.js', 'utf8');
function client(at, timerEnd, cached) {
  var clock = at, notes = 0, levels = [], elements = {}, events = {}, intervals = [];
  var store = cached || {}, sent = [], timers = {}, timerId = 0, held = [], hold = false, fail = false;
  function el(id) { return elements[id] || (elements[id] = { hidden: true, style: {}, value: '', textContent: '', setAttribute: function(k,v) {this[k]=v;}, getAttribute: function(){return '5';} }); }
  function D() { var a = [].slice.call(arguments); return a.length ? new (Function.prototype.bind.apply(Date,[null].concat(a)))() : new Date(clock); }
  D.now = function(){return clock;};
  function Audio() { this.currentTime=0; this.state='running'; this.destination={}; }
  Audio.prototype.createOscillator=function(){return {frequency:{},connect:function(){},start:function(){notes++;},stop:function(){},disconnect:function(){}};};
  Audio.prototype.createGain=function(){return {gain:{setValueAtTime:function(){},linearRampToValueAtTime:function(v){levels.push(v);}},connect:function(){},disconnect:function(){}};};
  var shared={revision:0,now:at,state:{mode:'timer',duration:1500000,taskEncoded:'',timer:{running:!!timerEnd,end:timerEnd||0,remaining:1500000,finished:false},watch:{running:false,started:0,elapsed:0}}};
  function XHR() {}
  XHR.prototype.open=function(){}; XHR.prototype.setRequestHeader=function(){};
  XHR.prototype.send=function(body){
    sent.push(body);
    var self=this;
    function respond(){
      if (body && body.indexOf('\ntask=')>=0) {
        if(fail){fail=false;self.status=503;self.onload();return;}
        var taskLine=body.split('\n').filter(function(line){return line.indexOf('task=')===0;})[0]; shared.state.taskEncoded=taskLine.slice(5); var labelLine=body.split('\n').filter(function(line){return line.indexOf('label=')===0;})[0];shared.state.labelId=labelLine?Number(labelLine.slice(6)):0;shared.revision++;
      }
      self.status=200;self.responseText=JSON.stringify(shared);self.onload();
    }
    if(hold && body && body.indexOf('command=task\n')===0){held.push(respond);}else{respond();}
  };
  var context={Date:D,document:{documentElement:{},body:{className:''},hidden:false,getElementById:el,querySelectorAll:function(){return [];},addEventListener:function(k,fn){events[k]=fn;}},window:{AudioContext:Audio,setInterval:function(fn){intervals.push(fn);},setTimeout:function(fn,delay){timers[++timerId]={fn:fn,due:clock+delay};return timerId;},clearTimeout:function(id){delete timers[id];},addEventListener:function(){}},XMLHttpRequest:XHR,localStorage:{getItem:function(k){return store[k]||null;},setItem:function(k,v){store[k]=v;}},btoa:function(v){return Buffer.from(v,'binary').toString('base64');},atob:function(v){return Buffer.from(v,'base64').toString('binary');},escape:escape,unescape:unescape,encodeURIComponent:encodeURIComponent,decodeURIComponent:decodeURIComponent};
  vm.runInNewContext(translations,context);vm.runInNewContext(source,context);events.click();
  return {el:el,store:store,sent:sent,shared:shared,context:context,levels:levels,count:function(){return notes;},now:function(){return clock;},poll:function(){intervals[1]();},step:function(ms){clock+=ms;Object.keys(timers).forEach(function(id){if(timers[id] && timers[id].due<=clock){var fn=timers[id].fn;delete timers[id];fn();}});intervals[0]();},hold:function(v){hold=v;},respond:function(){held.shift()();},fail:function(){fail=true;},edit:function(text){el('task').value=text;el('task').oninput();}};
}
var noon=new Date(2026,11,3,12,0,0).getTime();
var a=client(noon,noon+1000);a.step(1100);assert.equal(a.count(),1);a.step(1000);assert.equal(a.count(),1);assert(a.levels.indexOf(.05)>=0);
var evening=new Date(2026,11,3,17,59,59).getTime(), b=client(evening);b.step(1100);assert.equal(b.count(),3);b.step(1000);assert.equal(b.count(),3);
var c=client(noon);c.el('dialButton').onclick();assert.equal(c.sent[c.sent.length-1],'command=toggle\n\n');a.el('dialButton').onclick();assert.equal(a.sent[a.sent.length-1],'command=timer\nminutes=25\n');
var d=client(noon);d.edit('Українське завдання 🐧');d.step(600);assert.equal(Buffer.from(d.shared.state.taskEncoded,'base64').toString(),'Українське завдання 🐧');assert.equal(d.el('taskStatus').textContent,'Saved on all devices');assert(d.el('alert').hidden);
d.edit('');d.step(600);assert.equal(d.shared.state.taskEncoded,'');
d.fail();d.edit('Draft survives failure');d.step(600);assert(d.el('taskStatus').textContent.indexOf('Not saved')===0);assert(d.el('alert').hidden);d.poll();assert.equal(d.el('taskStatus').textContent,'Saved on all devices');
var e=client(noon);e.hold(true);e.edit('First');e.step(600);e.edit('Newest');e.step(600);e.respond();assert.equal(e.el('task').value,'Newest');e.hold(false);e.respond();assert.equal(Buffer.from(e.shared.state.taskEncoded,'base64').toString(),'Newest');
e.el('language').value='uk';e.el('language').onchange();assert.equal(e.context.document.documentElement.lang,'uk');assert.equal(e.el('task').placeholder,'Над чим працюємо?');
var restored=client(noon+2000,0,e.store);assert.equal(restored.context.document.documentElement.lang,'uk');
d.edit('Emoji \ud83d');d.step(600);assert.equal(Buffer.from(d.shared.state.taskEncoded,'base64').toString(),'Emoji ');
var immediate=client(noon);immediate.edit('Typed before start');immediate.el('dialButton').onclick();assert.equal(Buffer.from(immediate.shared.state.taskEncoded,'base64').toString(),'Typed before start');
var clockClient=client(noon);clockClient.el('format12').value='12';clockClient.el('format12').checked=true;clockClient.el('format12').onchange();assert.equal(clockClient.el('clock').textContent,'12:00');assert.equal(clockClient.el('clockPeriod').textContent,'PM');assert.equal(clockClient.el('workEnd').value,'06:00');
clockClient.el('workStart').value='12:30';clockClient.el('workStartPeriod').value='AM';clockClient.el('workStart').onchange();
clockClient.el('format24').value='24';clockClient.el('format24').checked=true;clockClient.el('format24').onchange();assert.equal(clockClient.el('workStart').value,'00:30');assert.equal(clockClient.el('workEnd').value,'18:00');
var en=Object.keys(e.context.window.DeskI18N.en).sort(),uk=Object.keys(e.context.window.DeskI18N.uk).sort();assert.deepEqual(en,uk);
var html=fs.readFileSync('public/index.html','utf8'), labels=html.match(/data-i18n(?:-aria)?="[^"]+"/g)||[];
labels.forEach(function(label){var key=label.split('=')[1].slice(1,-1);assert(e.context.window.DeskI18N.en[key],key);});
var f=client(noon);f.fail();f.edit('Recover draft after reload');f.step(600);var g=client(noon+1000,0,f.store);assert.equal(Buffer.from(g.shared.state.taskEncoded,'base64').toString(),'Recover draft after reload');
assert(!/\b(const|let)\s|=>|\.includes\(|\.padStart\(/.test(source+translations));
console.log('PASS: circle without task, timer/day sounds, Unicode/empty task, autosave failure/retry, stale acknowledgement, language persistence, IME safety, translation parity, ES5.');
