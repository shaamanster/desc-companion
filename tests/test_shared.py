"""Real shell + SQLite integration tests; all state lives in temporary directories."""
import base64, json, os, sqlite3, subprocess, tempfile, unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
def enc(value): return base64.b64encode(value.encode()).decode()
class TrackingTests(unittest.TestCase):
 def setUp(self):
  self.tmp = tempfile.TemporaryDirectory(); self.data = Path(self.tmp.name)
  self.now = 1800000000000
 def tearDown(self): self.tmp.cleanup()
 def call(self, cmd=None, endpoint='state', **fields):
  body = ('command='+cmd+'\n'+''.join(k+'='+str(v)+'\n' for k,v in fields.items())) if cmd else ''
  env = dict(os.environ, DESK_DATA_DIR=str(self.data), DESK_LIB_DIR=str(ROOT/'server'), DESK_NOW_MS=str(self.now), REQUEST_METHOD='POST' if cmd else 'GET', CONTENT_TYPE='application/octet-stream', CONTENT_LENGTH=str(len(body.encode())))
  proc = subprocess.run(['sh',str(ROOT/'public/cgi-bin'/endpoint)],input=body.encode(),env=env,capture_output=True)
  if proc.returncode: raise RuntimeError(proc.stderr.decode())
  header, payload = proc.stdout.decode().replace('\r\n','\n').split('\n\n',1)
  return header, json.loads(payload)
 def ok(self, cmd=None, endpoint='state', **fields):
  h,p=self.call(cmd,endpoint,**fields);self.assertNotIn('Status:',h);return p
 def rows(self, query):
  with sqlite3.connect(self.data/'desk-companion.sqlite3') as db: return db.execute(query).fetchall()
 def history(self, **kw): return self.ok('history','history',**kw)
 def test_padding_and_unicode(self):
  for name in ['', 'a', 'ab', 'abc', 'Test saving', 'Український текст', 'Завдання 🐧', "O'Reilly | <script>"]:
   data=self.ok('task',task=enc(name));self.assertEqual(data['state']['taskEncoded'],enc(name))
 def test_pause_resume_snapshot_and_partial_reset(self):
  label=self.ok('labelCreate','labels',name=enc('DigiPro'))['labels'][0]['id']
  self.ok('task',task=enc('digiprot'),label=label);self.ok('timer',minutes=25)
  self.now+=10000;self.ok('toggle');self.now+=20000
  self.assertEqual(self.history()['total'],10000)
  self.ok('task',task=enc('different task'));self.ok('toggle');self.now+=5000;self.ok('reset')
  history=self.history();row=history['sessions'][0]
  self.assertEqual((row['task'],row['label'],row['worked'],row['status']),('digiprot','DigiPro',15000,'stopped'))
  self.assertEqual(self.ok()['state']['timer']['remaining'],1500000)
  for _ in range(3): self.history();self.ok()
  self.assertEqual(self.rows('SELECT count(*) FROM sessions')[0][0],1)
  self.assertEqual(self.rows('SELECT count(*) FROM segments')[0][0],2)
 def test_start_atomically_captures_unsaved_text_and_label(self):
  label=self.ok('labelCreate','labels',name=enc('New label'))['labels'][0]['id']
  self.ok('timer',minutes=5,task=enc('Typed just now'),label=label)
  row=self.history()['sessions'][0]
  self.assertEqual((row['task'],row['label']),('Typed just now','New label'))
 def test_expiry_is_capped_and_stays_completed_on_restart(self):
  self.ok('timer',minutes=1);self.now+=600000
  row=self.history()['sessions'][0];self.assertEqual((row['worked'],row['status']),(60000,'completed'))
  self.ok('timer',minutes=5)
  previous=self.rows('SELECT status,ended_at FROM sessions WHERE id=1')[0]
  self.assertEqual(previous,('completed',1800000060000))
 def test_replacing_timer_records_partial_work(self):
  self.ok('timer',minutes=5);self.now+=7000;self.ok('timer',minutes=15)
  h=self.history();self.assertEqual(h['count'],2);self.assertEqual(h['total'],7000)
  self.assertEqual(self.rows("SELECT count(*) FROM segments WHERE ended_at IS NULL")[0][0],1)
 def test_stopwatch_and_mode_switch_exclude_pauses(self):
  self.ok('watchMode');self.ok('toggle');self.now+=9000;self.ok('timerMode')
  self.now+=50000;self.ok('watchMode');self.ok('toggle');self.now+=4000;self.ok('reset')
  self.assertEqual(self.history()['total'],13000)
 def test_date_range_clips_segments(self):
  start=self.now;self.ok('timer',minutes=5);self.now+=10000;self.ok('toggle')
  self.assertEqual(self.history(**{'from':start+5000,'to':start+8000})['total'],3000)
 def test_labels_sort_search_and_sql_escaping(self):
  for name in ['DigiPro', 'Other', "O'Reilly 🐧"]: self.ok('labelCreate','labels',name=enc(name))
  self.assertEqual(len(self.ok('labelCreate','labels',name=enc('digipro'))['labels']),3)
  self.ok('task',task=enc('Frontend fix'),label=1);self.ok('timer',minutes=5)
  self.now+=2000;self.ok('reset');self.ok('task',task=enc('Database fix'),label=2)
  self.ok('timer',minutes=5);self.now+=6000;self.ok('reset')
  self.assertEqual(self.history(search=enc('frontend'))['count'],1)
  self.assertEqual(self.history(label=2)['total'],6000)
  self.assertEqual(self.history(sort='worked',direction='asc')['sessions'][0]['task'],'Frontend fix')
  self.assertEqual(self.history(search=enc("' OR 1=1 --"))['count'],0)
 def test_pagination_preserves_overall_totals(self):
  for _ in range(52):
   self.ok('timer',minutes=1);self.now+=1000;self.ok('reset')
  h=self.history();self.assertEqual((h['count'],len(h['sessions']),h['total']),(52,50,52000))
  self.assertEqual(len(self.history(offset=50)['sessions']),2)
 def test_legacy_migration_tracks_only_after_upgrade(self):
  (self.data/'state').write_text('8|timer|1500000|1|'+str(self.now+20000)+'|1500000|0|0|0|0|'+enc('Legacy')+'\n')
  current=self.ok();self.assertEqual(current['state']['timer']['end'],self.now+20000)
  self.now+=5000;h=self.history();self.assertEqual(h['total'],5000);self.assertEqual(h['sessions'][0]['imported'],1)
  self.assertEqual(self.rows('SELECT count(*) FROM sessions')[0][0],1)
 def test_transaction_rolls_back_state_and_session_together(self):
  original=self.ok()
  with sqlite3.connect(self.data/'desk-companion.sqlite3') as db:
   db.execute("CREATE TRIGGER fail_segment BEFORE INSERT ON segments BEGIN SELECT RAISE(ABORT,'test failure'); END")
  with self.assertRaises(RuntimeError): self.ok('timer',minutes=5)
  self.assertEqual(self.ok()['revision'],original['revision'])
  self.assertEqual(self.rows('SELECT count(*) FROM sessions')[0][0],0)
 def test_concurrent_commands_have_one_active_segment(self):
  self.ok()
  with ThreadPoolExecutor(max_workers=4) as pool: list(pool.map(lambda _:self.ok('timer',minutes=5),range(8)))
  self.assertEqual(self.rows('SELECT count(*) FROM sessions')[0][0],8)
  self.assertEqual(self.rows('SELECT count(*) FROM segments WHERE ended_at IS NULL')[0][0],1)
 def test_invalid_inputs(self):
  for cmd,ep,fields in [('timer','state',{'minutes':999999}),('task','state',{'task':'$(bad)'}),('task','state',{'task':enc('a'),'label':999}),('history','history',{'sort':'task;DROP TABLE labels'}),('labelCreate','labels',{'name':enc('  ')})]:
   self.assertIn('400',self.call(cmd,ep,**fields)[0])
if __name__=='__main__': unittest.main()
