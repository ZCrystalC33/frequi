import hashlib
import pathlib

src = pathlib.Path(r"C:\Users\S.M.Project_Snow\frequi\dist20")
dst = pathlib.Path(r"C:\Users\S.M.Project_Snow\freqtrade\freqtrade\rpc\api_server\ui\installed")


def h(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()


def index(root):
    out = {}
    for p in root.rglob("*"):
        if p.is_file():
            out[p.relative_to(root).as_posix()] = h(p)
    return out


sf, df = index(src), index(dst)
same = sum(1 for k in sf if k in df and sf[k] == df[k])
diff = [k for k in sf if k in df and sf[k] != df[k]]
missing = [k for k in sf if k not in df]
extra = [k for k in df if k not in sf]

print(f"build 檔案數: {len(sf)}   部署檔案數: {len(df)}")
print(f"same={same}  diff={len(diff)}  missing={len(missing)}  extra={len(extra)}")
for label, items in (("DIFF", diff), ("MISSING", missing), ("EXTRA", extra)):
    if items:
        print(f"{label}: {items[:6]}")

ver = dst / ".uiversion"
print("uiversion:", ver.read_text(encoding="utf-8").strip() if ver.exists() else "(missing)")
