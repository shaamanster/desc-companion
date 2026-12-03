import os, subprocess, tempfile, json, base64
from pathlib import Path
script=str(Path('public/cgi-bin/state').resolve())
with tempfile.TemporaryDirectory() as d:
 def request(command=None, extra='', ctype='application/octet-stream'):
  body=('command='+command+'\n'+extra+'\n') if command else ''
  env=dict(os.environ,DESK_DATA_DIR=d,REQUEST_METHOD='POST' if command else 'GET',CONTENT_TYPE=ctype,CONTENT_LENGTH=str(len(body.encode())))
  out=subprocess.check_output(['sh',script],input=body.encode(),env=env,stderr=subprocess.PIPE).decode()
  headers,body=out.replace('\r\n','\n').split('\n\n',1)
  return headers,json.loads(body)
 _,a=request(); assert a['state']['timer']['remaining']==1500000
 _,a=request('timer','minutes=5'); assert a['state']['timer']['running']
 _,b=request(); assert a['state']==b['state']
 _,a=request('toggle'); assert not a['state']['timer']['running']
 _,b=request('toggle'); assert b['state']['timer']['running']
 _,b=request('watchMode'); assert b['state']['mode']=='watch' and not b['state']['timer']['running']
 _,b=request('toggle'); assert b['state']['watch']['running']
 _,b=request('timerMode'); assert not b['state']['watch']['running']
 encoded=base64.b64encode('Спільне завдання 🐧'.encode()).decode()
 _,b=request('task','task='+encoded); assert b['state']['taskEncoded']==encoded
 _,b=request(); assert b['state']['taskEncoded']==encoded
 for task in ['', 'a', 'ab', 'abc', 'Test saving', 'Український текст', 'Завдання 🐧']:
  encoded=base64.b64encode(task.encode()).decode()
  _,b=request('task','task='+encoded)
  assert b['state']['taskEncoded']==encoded, task
 headers,_=request('timer','minutes=999999'); assert '400' in headers
 headers,_=request('task','task=$(touch /tmp/desk-bad)'); assert '400' in headers
 headers,_=request('reset',ctype='text/plain'); assert '415' in headers
 _,b=request('reset'); assert b['state']['timer']['remaining']==1500000
 _,b=request('timer','minutes=1')
 f=Path(d)/'state'; fields=f.read_text().strip().split('|');fields[4]=str(b['now']-1000);f.write_text('|'.join(fields)+'\n')
 _,b=request(); assert b['state']['timer']['finished'] and not b['state']['timer']['running']
 rev=b['revision'];_,b=request();assert b['revision']==rev
 print('PASS: shared read, start, pause/resume, mode switching, stopwatch, Unicode task, persistence, invalid input/content-type, expired timer once.')
