#!/bin/bash
# codex 當獨立評審, 同一張圖平行評 N 次 -> <target dir>/codex_1.json ... codex_N.json
# usage: bash judge.sh <target dir> <image file name in target dir> <rubric.txt> <N> <ref1> [ref2 ...]
# 評參考圖本身 (驗證評分表) 時: target dir 放參考圖所在資料夾, image 填參考圖檔名, 輸出檔名改成 refcheck_<圖名>_N.json
set -u
DIR="$1"; IMG="$2"; RUB="$(cd "$(dirname "$3")" && pwd)/$(basename "$3")"; N="$4"; shift 4
REFS=(); NAMES=()
for f in "$@"; do REFS+=(-i "$(cd "$(dirname "$f")" && pwd)/$(basename "$f")"); NAMES+=("$(basename "${f%.*}")"); done
cd "$DIR" || exit 1
PREFIX=codex; [ "$IMG" != image.png ] && PREFIX="refcheck_${IMG%.*}"
TASK=".judge_task_$$.txt"
{ printf 'You are a strict, independent art director. The attached images are, in order: %s, and finally the image to judge (%s, also in the current directory).\n' "$(IFS=,; echo "${NAMES[*]}")" "$IMG"
  printf 'Open %s and inspect it closely, including zoomed-in crops, before scoring. Score every rubric item 0-10: 8 means it clearly meets the requirement; a borderline case is 7. Give each item one short reason in Traditional Chinese; for any item below 8, say concretely what is wrong and where. Do not modify any file.\n' "$IMG"
  if [ "$IMG" != image.png ]; then
    printf 'IMPORTANT: %s is itself one of the reference images. This run checks whether the rubric is fair. Score ONLY the items marked "(from %s)"; give every other item "score": null. Ignore JPEG compression and resizing artifacts: they are not part of the style.\n' "$IMG" "${IMG%.*}"
  fi
  printf 'Output ONLY a JSON array, one object per rubric item in rubric order: [{"item": "<item name>", "score": <int or null>, "reason": "<text>"}]\n\nRubric:\n'
  cat "$RUB"; } > "$TASK"
for i in $(seq 1 "$N"); do
  codex exec --skip-git-repo-check --sandbox read-only -C . "${REFS[@]}" -i "$IMG" -o "${PREFIX}_$i.json" - < "$TASK" > ".judge_log_$i.txt" 2>&1 &
done
wait; rm -f "$TASK"
python - "$PREFIX" "$N" <<'PY'
import json, re, sys
sys.stdout.reconfigure(encoding="utf-8"); sys.stderr.reconfigure(encoding="utf-8")
p, n = sys.argv[1], int(sys.argv[2])
runs = []
for i in range(1, n + 1):
    try:
        t = open(f"{p}_{i}.json", encoding="utf-8").read()
        t = re.sub(r"^```(json)?|```$", "", t.strip(), flags=re.M).strip()
        data = json.loads(t)
    except FileNotFoundError:
        sys.exit(f"第 {i} 次評分沒有產出 {p}_{i}.json, 看 .judge_log_{i}.txt")
    except json.JSONDecodeError as e:
        sys.exit(f"{p}_{i}.json 不是合法 JSON ({e}); 打開檔案看 codex 回了什麼, 或重跑這次評分")
    json.dump(data, open(f"{p}_{i}.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    runs.append(data)
for k, row in enumerate(runs[0]):
    s = [r[k]["score"] for r in runs]
    if any(v is None for v in s):
        continue
    print(f'{row["item"]}: {s} avg {sum(s)/len(s):.1f}')
    for r in runs:
        if r[k]["score"] < 8: print("   -", r[k]["reason"])
PY
