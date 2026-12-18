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


GOOGLE_PLAY_RULES = (
    b"  - 'DOMAIN-REGEX,^r+[0-9]+(---|\\.)sn-(2x3|ni5|j5o)[a-zA-Z0-9]+\\.(xn--ngstr-lra8j|gvt1)\\.com$,DIRECT'\n"
    b"  - DOMAIN-SUFFIX,xn--ngstr-lra8j.com,VPN\n"
    b"  - DOMAIN-SUFFIX,gvt1.com,VPN\n"
    b"  - DOMAIN-SUFFIX,gvt2.com,VPN\n"
    b"  - DOMAIN-SUFFIX,gvt3.com,VPN\n"
    b"  - DOMAIN,dl.google.com,VPN\n"
    b"  - DOMAIN,dl-ssl.google.com,VPN\n"
    b"  - DOMAIN,redirector.c.play.google.com,VPN\n"
)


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
    has_providers = b"u30-reject" in base
    has_gplay = GOOGLE_PLAY_RULES in base
    if not has_gplay and b"xn--ngstr-lra8j.com" in base:
        raise ValueError("existing Google Play rules need manual review")
    if has_providers and has_gplay:
        raise ValueError("providers and Google Play rules already installed")

    files = {}
    cfg = base
    if not has_providers:
        providers = b""
        rules = b""
        for key, action in [("reject", "REJECT"), ("vpn", "VPN"), ("direct", "DIRECT"), ("all", "VPN")]:
            name = "u30-" + key
            providers += (f"  {name}:\n    type: file\n    behavior: classical\n"
                          f"    path: ./{name}.yaml\n").encode()
            rules += f"  - RULE-SET,{name},{action},no-resolve\n".encode()
            files[name + ".yaml"] = b"payload: []\n"
        # Require the existing local CN rules. Do not silently add downloads or change DNS.
        cfg = once(cfg, b"\nrule-providers:\n", b"\nrule-providers:\n" + providers)
        cn_anchor = b"  - DOMAIN-SUFFIX,cn,DIRECT\n"
        if has_gplay:
            cfg = once(cfg, cn_anchor, rules + cn_anchor)
        else:
            prefix = b"\nrules:\n" + cn_anchor
            cfg = once(cfg, prefix, b"\nrules:\n" + GOOGLE_PLAY_RULES + rules + cn_anchor)
    else:
        reject_prefix = b"\nrules:\n  - RULE-SET,u30-reject,REJECT,no-resolve\n"
        cfg = once(cfg, reject_prefix,
                   b"\nrules:\n" + GOOGLE_PLAY_RULES + b"  - RULE-SET,u30-reject,REJECT,no-resolve\n")

    files["config.yaml"] = cfg
    files["vpn-service.sh"] = once(previous["vpn-service.sh"], sha(base).encode(),
                                    sha(files["config.yaml"]).encode())
    write_payload(source, out, raw, manifest, records, files, previous)


def prepare_management(source, out, build):
    """Update the native bridge's webctl and the module's UFI plugin together."""
    raw = (source / "manifest.json").read_bytes()
    manifest = json.loads(raw)
    if manifest["version"] != "1.3.0" or manifest["moduleId"] != "codex_u30pro_vpn":
        raise ValueError("unexpected module")
    records = {entry["path"]: entry for entry in manifest["files"]}
    files = {}
    for name, replacement in (("webctl", build / "webctl"),
                              ("U30ProVPN.txt", build / "web-ui/U30ProVPN.txt")):
        old = (source / name).read_bytes()
        record = records["payload/" + name]
        if sha(old) != record["sha256"] or len(old) != record["bytes"]:
            raise ValueError("manifest mismatch: " + name)
        files[name] = replacement.read_bytes()
    if files["webctl"][:6] != b"\x7fELF\x02\x01" or files["webctl"][18:20] != b"\xb7\x00":
        raise ValueError("expected ARM64 webctl")
    if not files["U30ProVPN.txt"].startswith(b"<!-- [KANO_PLUGIN_START] U30ProVPN -->"):
        raise ValueError("unexpected plugin")
    write_payload(source, out, raw, manifest, records, files, tuple(files))


def write_payload(source, out, raw, manifest, records, files, previous):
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
    if len(sys.argv) == 5 and sys.argv[1] == "--management":
        prepare_management(Path(sys.argv[2]), Path(sys.argv[3]), Path(sys.argv[4]))
    elif len(sys.argv) == 3:
        prepare(Path(sys.argv[1]), Path(sys.argv[2]))
    else:
        raise SystemExit("usage: prepare-routes.py INPUT OUTPUT or --management INPUT OUTPUT BUILD")
