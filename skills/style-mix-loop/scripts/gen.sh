#!/bin/bash
# 用 headless codex 生一張圖 -> <round>/raw.png
# usage: bash gen.sh <round dir> <landscape|portrait|square> <ref1> [ref2 ...]
# <round dir>/prompt.txt 必須先寫好; 參考圖依序附上, prompt 裡用檔名 (A、B...) 指稱
set -u
R="$1"; ORI="$2"; shift 2
REFS=(); NAMES=()
for f in "$@"; do REFS+=(-i "$(cd "$(dirname "$f")" && pwd)/$(basename "$f")"); NAMES+=("$(basename "${f%.*}")"); done
cd "$R" || exit 1
{ printf 'Use the image_generation tool to create ONE %s image (the largest %s size available) and save it as raw.png in the current directory. Do not post-process it and do not modify any other file. The attached images are the references named in the prompt, in this order: %s\n\nImage prompt:\n' "$ORI" "$ORI" "$(IFS=,; echo "${NAMES[*]}")"; cat prompt.txt; } > .gen_task.txt
codex exec --skip-git-repo-check --sandbox workspace-write -C . "${REFS[@]}" - < .gen_task.txt > .gen_log.txt 2>&1
rm -f .gen_task.txt
[ -f raw.png ] && echo "raw.png ok" || { echo "raw.png 沒有產出, 看 $R/.gen_log.txt"; exit 1; }
