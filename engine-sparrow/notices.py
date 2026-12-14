# python3 -I notices.py ../THIRD-PARTY.md: rewrites that file's list of the crates built into src/sparrow/wasm.js, with
# their licences (everything after its "written by engine-sparrow/notices.py" line; the notices above it are kept).
import json, subprocess, sys
m = json.loads(subprocess.run(["cargo", "metadata", "--format-version", "1", "--filter-platform", "wasm32-unknown-unknown"],
                              capture_output=True, check=True, text=True).stdout)
res = m["resolve"]; nodes = {n["id"]: n for n in res["nodes"]}; pk = {p["id"]: p for p in m["packages"]}
seen, todo = set(), [res["root"]]
while todo:
    x = todo.pop()
    if x in seen: continue
    seen.add(x)
    todo += [d["pkg"] for d in nodes[x]["deps"] if any(k["kind"] in (None, "normal") for k in d["dep_kinds"])]
path = sys.argv[1]; text = open(path).read()
mark = text.index("\n", text.index("written by engine-sparrow/notices.py")) + 1
out = [text[:mark]]
out.append("| crate | version | licence | source |\n|---|---|---|---|\n")
for i in sorted(seen - {res["root"]}, key=lambda i: pk[i]["name"]):
    p = pk[i]
    out.append(f"| {p['name']} | {p['version']} | {p['license'] or '?'} | {p.get('repository') or ''} |\n")
open(path, "w").write("".join(out))
