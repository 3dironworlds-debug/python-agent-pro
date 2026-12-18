"""Build and validate a VSIX archive without npm dependencies."""
from pathlib import Path
from xml.etree import ElementTree as ET
from xml.sax.saxutils import escape
import json
import re
import sys
import zipfile

root = Path(__file__).resolve().parent.parent
pkg = json.loads((root / "package.json").read_text(encoding="utf-8"))
version = pkg["version"]
output = Path(sys.argv[1]) if len(sys.argv) > 1 else root / f"python-agent-local-{version}.vsix"
manifest = (root / "tools/extension.vsixmanifest").read_text(encoding="utf-8")
manifest = re.sub(r'(<Identity[^>]*\bVersion=")[^"]+(")', lambda m: m[1]+version+m[2], manifest, count=1)
manifest = re.sub(r'<Description xml:space="preserve">.*?</Description>',
                  lambda _: f'<Description xml:space="preserve">{escape(pkg["description"])}</Description>', manifest)
files = [root/n for n in ("package.json", "package.nls.json", "package.nls.fa.json", "README.md", "README.fa.md")]
files += list((root/"out").glob("*.js")) + list((root/"media").glob("*.svg")) + list((root/"assets").glob("*.png"))
files += [root/n for n in ("LICENSE", "CHANGELOG.md", "SECURITY.md", "TESTING.md", "assets/SCREENSHOTS.md") if (root/n).is_file()]
ct = (root/"tools/content-types.xml").read_text(encoding="utf-8").replace(
    "</Types>", '  <Default Extension="png" ContentType="image/png" />\n  <Override PartName="/extension/LICENSE" ContentType="text/plain" />\n</Types>')
def add(z, name, data):
    info = zipfile.ZipInfo(name, date_time=(2020,1,1,0,0,0))
    info.compress_type = zipfile.ZIP_DEFLATED
    info.external_attr = 0o644 << 16
    z.writestr(info, data)
with zipfile.ZipFile(output, "w") as z:
    add(z, "[Content_Types].xml", ct.encode("utf-8"))
    add(z, "extension.vsixmanifest", manifest.encode("utf-8"))
    for f in sorted(files):
        add(z, "extension/" + f.relative_to(root).as_posix(), f.read_bytes())
with zipfile.ZipFile(output) as z:
    assert z.testzip() is None
    archived = json.loads(z.read("extension/package.json"))
    assert archived["version"] == version
    metadata = ET.fromstring(z.read("extension.vsixmanifest"))
    ns = {"v":"http://schemas.microsoft.com/developer/vsx-schema/2011"}
    identity = metadata.find("v:Metadata/v:Identity", ns)
    assert identity is not None
    assert (identity.get("Version"), identity.get("Id"), identity.get("Publisher")) == (version, pkg["name"], pkg["publisher"])
    assert "extension/" + pkg["main"].removeprefix("./") in z.namelist()
    ET.fromstring(z.read("[Content_Types].xml"))
    assert len(z.namelist()) == len(set(z.namelist()))
print(f"Verified VSIX: {output}")
