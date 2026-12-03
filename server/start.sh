#!/bin/sh
set -eu
umask 077
mkdir -p /data/public /data/tmp
REQUEST_METHOD=GET DESK_FORCE_PUBLISH=1 /www/cgi-bin/state >/dev/null
exec httpd -f -p 8080 -h /www
