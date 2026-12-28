#!/bin/bash
# usage: go.sh car views [extra]
cd "$(dirname "$0")/.."; S="${SHOTS:-/tmp/shots}"; mkdir -p "$S"
node dev/shoot-cars.mjs $S "$1" "$2" "$3"
f=(); for c in ${1//,/ }; do for v in ${2//,/ }; do f+=($S/$c-$v.png); done; done
montage "${f[@]}" -tile 2x -geometry +4+4 $S/m.png
