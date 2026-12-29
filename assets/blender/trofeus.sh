#!/bin/bash
# Gera os troféus da carreira (<ano>) e dos Campeonatos (<id>) em public/trofeus/*.webp. Uso: assets/blender/trofeus.sh [anos ou ids...]
# (sem nada = todos; 3 Blender por vez. Precisa do Blender em flatpak e do ImageMagick)
cd "$(dirname "$0")/../.." || exit 1
TMP="$HOME/.cache/ftv-trofeus"; mkdir -p "$TMP" public/trofeus
[ $# -eq 0 ] && set -- $(grep -oE "^    ('[a-z]+'|[0-9]{4}): T\(" assets/blender/gerar_trofeus.py | grep -oE "[a-z]+|[0-9]{4}")
printf '%s\n' "$@" | xargs -P3 -I{} sh -c '
  flatpak run org.blender.Blender -b -t 4 --python "$PWD/assets/blender/gerar_trofeus.py" -- "'"$TMP"'" --so={} 2>&1 | grep -E "Traceback|Error|File \"|OK trofeu"
  magick "'"$TMP"'/{}.png" -quality 86 -define webp:alpha-quality=90 "public/trofeus/{}.webp"'
