# Shared BusyBox CGI helpers. SQLite is the source of truth; public JSON is a cache.
set -eu
export LC_ALL=C
DATA=${DESK_DATA_DIR:-/data}
LIB=${DESK_LIB_DIR:-/app}
DB="$DATA/desk-companion.sqlite3"
reply_error() {
 printf 'Status: %s\r\nContent-Type: application/json\r\nCache-Control: no-store\r\n\r\n{"error":"%s"}\n' "$1" "$2"
 exit 0
}
headers() { printf 'Content-Type: application/json\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\n\r\n'; }
uint() {
 case "$1" in ''|*[!0-9]*) reply_error '400 Bad Request' 'number';; esac
 [ "${#1}" -le 15 ] && [ "$1" -le "$2" ] || reply_error '400 Bad Request' 'number'
}
encoded() {
 [ "${#1}" -le 960 ] || reply_error '400 Bad Request' 'text_length'
 case "$1" in *[!A-Za-z0-9+/=]*) reply_error '400 Bad Request' 'text_encoding';; esac
 printf '%s' "$1" | base64 -d >/dev/null 2>&1 || reply_error '400 Bad Request' 'text_encoding'
}
text_sql() {
 hex=$(printf '%s' "$1" | base64 -d | od -An -v -tx1 | tr -d ' \n')
 printf "CAST(X'%s' AS TEXT)" "$hex"
}
body() {
 has_task=0 command=read minutes= task_input= label_input=0 name_input= search_input= from_input=0 to_input=0 offset_input=0 sort_input=started direction_input=desc
 case "${REQUEST_METHOD:-GET}" in GET) return;; POST) :;; *) reply_error '405 Method Not Allowed' 'method';; esac
 [ "${CONTENT_TYPE:-}" = application/octet-stream ] || reply_error '415 Unsupported Media Type' 'content_type'
 uint "${CONTENT_LENGTH:-}" 4096
 payload=$(dd bs=1 count="$CONTENT_LENGTH" 2>/dev/null)
 while IFS= read -r line; do
  key=${line%%=*}; value=${line#*=}
  case "$key" in
   command) command=$value;; minutes) minutes=$value;; task) task_input=$value; has_task=1;; label) label_input=$value;; name) name_input=$value;;
   search) search_input=$value;; from) from_input=$value;; to) to_input=$value;; offset) offset_input=$value;; sort) sort_input=$value;; direction) direction_input=$value;;
   '') :;; *) reply_error '400 Bad Request' 'field';;
  esac
 done <<EOF
$payload
EOF
}
sql() { sqlite3 -batch -bail -cmd '.timeout 5000' "$DB" "PRAGMA foreign_keys=ON; $1"; }
lock_store() {
 umask 077
 mkdir -p "$DATA/public"
 exec 9>>"$DATA/lock"
 flock -x 9
 version=$(sql 'PRAGMA user_version;')
 case "$version" in 0) sql "$(cat "$LIB/schema.sql")";; 1) :;; *) reply_error '500 Internal Server Error' 'schema_version';; esac
 now=${DESK_NOW_MS:-$(( $(date +%s) * 1000 ))}
 actions= changed=0
 rev=0 mode=timer duration=1500000 trun=0 tend=0 trem=1500000 finished=0 wrun=0 wstart=0 welapsed=0 task= label=0 tid=0 wid=0
 nextid=$(sql 'SELECT coalesce(max(id),0)+1 FROM sessions;')
 record=$(sql "SELECT revision,mode,duration,trun,tend,trem,finished,wrun,wstart,welapsed,task,coalesce(label_id,0),coalesce(timer_session,0),coalesce(watch_session,0) FROM app_state WHERE id=1;")
 if [ -n "$record" ]; then
  IFS='|' read -r rev mode duration trun tend trem finished wrun wstart welapsed task label tid wid <<EOF
$record
EOF
 else
  # Read the previous file format once. Never invent work before the upgrade.
  if [ -f "$DATA/state" ]; then IFS='|' read -r rev mode duration trun tend trem finished wrun wstart welapsed task < "$DATA/state"; fi
  task_expr=$(text_sql "$task")
  if [ "$trun" = 1 ] && [ "$now" -lt "$tend" ]; then new_session timer 1; tid=$sid; fi
  if [ "$wrun" = 1 ]; then new_session watch 1; wid=$sid; fi
  changed=1
 fi
 task_expr=$(text_sql "$task")
}
add_sql() { actions="$actions
$1"; changed=1; }
new_session() {
 sid=$nextid; nextid=$((nextid+1))
 session_mode=$1; imported=${2:-0}
 add_sql "INSERT INTO sessions(id,task,label_id,mode,started_at,status,imported) VALUES($sid,$task_expr,NULLIF($label,0),'$session_mode',$now,'running',$imported);"
 if [ "$session_mode" = timer ]; then deadline=$tend; else deadline=NULL; fi
 add_sql "INSERT INTO segments(session_id,started_at,deadline) VALUES($sid,$now,$deadline);"
}
close_segment() {
 [ "$1" -gt 0 ] || return 0
 add_sql "UPDATE segments SET ended_at=max(started_at,min($2,coalesce(deadline,$2))) WHERE session_id=$1 AND ended_at IS NULL;"
}
end_session() {
 [ "$1" -gt 0 ] || return 0
 close_segment "$1" "$3"
 add_sql "UPDATE sessions SET status='$2',ended_at=$3 WHERE id=$1 AND status IN ('running','paused');"
}
normalize() {
 if [ "$trun" = 1 ] && [ "$now" -ge "$tend" ]; then
  end_session "$tid" completed "$tend"
  trun=0 trem=0 finished=1 changed=1
 fi
}
pause_all() {
 if [ "$trun" = 1 ]; then
  close_segment "$tid" "$now"
  [ "$tid" -eq 0 ] || add_sql "UPDATE sessions SET status='paused' WHERE id=$tid;"
  trem=$((tend-now)); [ "$trem" -ge 0 ] || trem=0; trun=0
 fi
 if [ "$wrun" = 1 ]; then
  close_segment "$wid" "$now"
  [ "$wid" -eq 0 ] || add_sql "UPDATE sessions SET status='paused' WHERE id=$wid;"
  welapsed=$((welapsed+now-wstart)); wrun=0
 fi
}
save_state() {
 if [ "$changed" = 1 ]; then
  rev=$((rev+1))
  sql "BEGIN IMMEDIATE;
$actions
INSERT OR REPLACE INTO app_state VALUES(1,$rev,'$mode',$duration,$trun,$tend,$trem,$finished,$wrun,$wstart,$welapsed,'$task',NULLIF($label,0),NULLIF($tid,0),NULLIF($wid,0));
COMMIT;" >/dev/null
 fi
}
state_json() {
 sql "SELECT json_object('revision',revision,'now',$now,'labels',json((SELECT json_group_array(json_object('id',id,'name',name)) FROM (SELECT * FROM labels ORDER BY name COLLATE NOCASE))), 'state',json_object('mode',mode,'duration',duration,'taskEncoded',task,'labelId',coalesce(label_id,0),'timer',json_object('running',json(CASE trun WHEN 1 THEN 'true' ELSE 'false' END),'end',tend,'remaining',trem,'finished',json(CASE finished WHEN 1 THEN 'true' ELSE 'false' END)),'watch',json_object('running',json(CASE wrun WHEN 1 THEN 'true' ELSE 'false' END),'started',wstart,'elapsed',welapsed))) FROM app_state WHERE id=1;"
}
publish() {
 if [ "$changed" = 1 ] || [ "${DESK_FORCE_PUBLISH:-0}" = 1 ] || [ ! -f "$DATA/public/state.json" ]; then
  state_json > "$DATA/public/state.json.tmp"
  chmod 644 "$DATA/public/state.json.tmp"
  mv "$DATA/public/state.json.tmp" "$DATA/public/state.json"
 fi
}
