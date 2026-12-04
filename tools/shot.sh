#!/bin/sh
# dev helper: screenshot of the primary monitor via the native helper -> $1
OUT="${1:-shot.jpg}"
printf '{"id":1,"cmd":"capture","x":0,"y":0,"w":%s,"h":%s,"savePath":"%s"}\n' "${W:-2560}" "${H:-1440}" "$OUT" | (cat; sleep 2) | native/out/DsqHelper.exe > /dev/null
