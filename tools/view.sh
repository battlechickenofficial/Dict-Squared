#!/bin/sh
# dev: render a tool off-screen and screenshot it.  tools/view.sh <tool> <out.png> [extra store json]
EXTRA="${3:-{\}}"
timeout 8 node tools/cdp.js eval "import('./js/lib.js').then(m => { m.setStore(Object.assign({open:true, closing:false, view:'dashboard', tool:'$1', capture:''}, $EXTRA)); return 'ok'; })" > /dev/null
sleep 1.2
timeout 10 node tools/cdp.js shot "$2"
