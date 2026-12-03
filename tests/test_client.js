var fs=require('fs'),vm=require('vm'),assert=require('assert');
var src=fs.readFileSync('public/app.js','utf8');
function run(at,timerEnd){var clock=at,notes=0,levels=[],els={},events={},intervals=[],store={},sent=[];
function el(id){return els[id]||(els[id]={hidden:true,style:{},value:'',textContent:'',setAttribute:function(){},getAttribute:function(){return '5';}});}
function D(){var args=[].slice.call(arguments);return args.length?new (Function.prototype.bind.apply(Date,[null].concat(args)))():new Date(clock);}D.now=function(){return clock;};
function AC(){this.currentTime=0;this.state='running';this.destination={};}AC.prototype.createOscillator=function(){return{frequency:{},connect:function(){},start:function(){notes++;},stop:function(){},disconnect:function(){}};};AC.prototype.createGain=function(){return{gain:{setValueAtTime:function(){},linearRampToValueAtTime:function(v){levels.push(v);}},connect:function(){},disconnect:function(){}};};
var shared={revision:0,now:at,state:{mode:'timer',duration:1500000,taskEncoded:'',timer:{running:!!timerEnd,end:timerEnd||0,remaining:1500000,finished:false},watch:{running:false,started:0,elapsed:0}}};
function XHR(){}XHR.prototype.open=function(){};XHR.prototype.setRequestHeader=function(){};XHR.prototype.send=function(body){sent.push(body);this.status=200;this.responseText=JSON.stringify(shared);this.onload();};
var ctx={Date:D,document:{body:{className:''},hidden:false,getElementById:el,querySelectorAll:function(){return[];},addEventListener:function(k,fn){events[k]=fn;}},window:{AudioContext:AC,setInterval:function(fn){intervals.push(fn);},setTimeout:function(){},clearTimeout:function(){},addEventListener:function(){}},XMLHttpRequest:XHR,localStorage:{getItem:function(k){return store[k]||null;},setItem:function(k,v){store[k]=v;}},btoa:function(v){return Buffer.from(v,'binary').toString('base64');},atob:function(v){return Buffer.from(v,'base64').toString('binary');},escape:escape,unescape:unescape,encodeURIComponent:encodeURIComponent,decodeURIComponent:decodeURIComponent};
vm.runInNewContext(src,ctx);events.click();return{tick:function(ms){clock+=ms;intervals[0]();},sent:sent,count:function(){return notes;},levels:levels,el:el};}
var noon=new Date(2026,11,3,12,0,0).getTime(),a=run(noon,noon+1000);a.tick(1100);assert.equal(a.count(),1);a.tick(1000);assert.equal(a.count(),1);assert(a.levels.indexOf(.05)>=0);
var evening=new Date(2026,11,3,17,59,59).getTime(),b=run(evening);b.tick(1100);assert.equal(b.count(),3);b.tick(1000);assert.equal(b.count(),3);
console.log('PASS: timer one quiet tone; workday three quiet tones once; peak gain 0.05.');

var c=run(noon);c.el('dialButton').onclick();assert.equal(c.sent[c.sent.length-1],'command=toggle\n\n');
a.el('dialButton').onclick();assert.equal(a.sent[a.sent.length-1],'command=timer\nminutes=25\n');
console.log('PASS: tapping circle works with empty task; finished timer restarts at 25 minutes.');
