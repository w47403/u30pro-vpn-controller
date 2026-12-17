"""Offline staging only. Input is a verified copy of the installed 1.3.0 metadata.
Never use web/state.json or provider credentials as inputs.
"""
import hashlib
import json
from pathlib import Path
import sys


def sha(data):
    return hashlib.sha256(data).hexdigest()


def once(data, original, replacement):
    if data.count(original) != 1:
        raise ValueError("expected one matching configuration anchor")
    return data.replace(original, replacement)


def prepare(source, out):
    raw = (source / "manifest.json").read_bytes()
    manifest = json.loads(raw)
    if manifest["version"] != "1.3.0":
        raise ValueError("unexpected module version")
    records = {entry["path"]: entry for entry in manifest["files"]}
    previous = {}
    for name in ("config.yaml", "vpn-service.sh"):
        data = (source / name).read_bytes()
        entry = records["payload/" + name]
        if sha(data) != entry["sha256"] or len(data) != entry["bytes"]:
            raise ValueError("manifest mismatch: " + name)
        previous[name] = data

    base = previous["config.yaml"]
    if b"u30-reject" in base:
        raise ValueError("providers already installed")
    providers = b""
    rules = b""
    files = {}
    for key, action in [("reject", "REJECT"), ("vpn", "VPN"), ("direct", "DIRECT"), ("all", "VPN")]:
        name = "u30-" + key
        providers += (f"  {name}:\n    type: file\n    behavior: classical\n"
                      f"    path: ./{name}.yaml\n").encode()
        rules += f"  - RULE-SET,{name},{action},no-resolve\n".encode()
        files[name + ".yaml"] = b"payload: []\n"
    # Require the existing local CN rules. Do not silently add downloads or change DNS.
    cfg = once(base, b"\nrule-providers:\n", b"\nrule-providers:\n" + providers)
    prefix = b"\nrules:\n  - DOMAIN-SUFFIX,cn,DIRECT\n"
    files["config.yaml"] = once(cfg, prefix, b"\nrules:\n" + rules + prefix[len(b"\nrules:\n"):])
    files["vpn-service.sh"] = once(previous["vpn-service.sh"], sha(base).encode(),
                                    sha(files["config.yaml"]).encode())
    for name in previous:
        records["payload/" + name].update(bytes=len(files[name]), sha256=sha(files[name]))
    files["manifest.json"] = (json.dumps(manifest, indent=2, ensure_ascii=False) + "\n").encode()
    for name in ("prepared.json", "installation.json", "journal.json"):
        data = (source / name).read_bytes()
        if json.loads(data)["manifestSha256"] != sha(raw):
            raise ValueError("ownership mismatch: " + name)
        files[name] = once(data, sha(raw).encode(), sha(files["manifest.json"]).encode())
    out.mkdir(mode=0o700)
    for name, data in files.items():
        (out / name).write_bytes(data)


if __name__ == "__main__":
    prepare(Path(sys.argv[1]), Path(sys.argv[2]))
