from pathlib import Path
import json, zipfile, sys, re
root=Path(__file__).resolve().parent.parent
pkg=json.loads((root/'package.json').read_text())
version=pkg['version']
output=Path(sys.argv[1]) if len(sys.argv)>1 else root/f'python-agent-local-{version}.vsix'
manifest=(root/'tools/extension.vsixmanifest').read_text().replace('Version="2.1.0"',f'Version="{version}"')
manifest=re.sub(r'<Description xml:space="preserve">.*?</Description>',f'<Description xml:space="preserve">{pkg["description"]}</Description>',manifest)
files=[root/'package.json',root/'package.nls.json',root/'package.nls.fa.json',root/'README.md',root/'README.fa.md']
# Include the README's image references and license where available.
files+=list((root/'out').glob('*.js'))+list((root/'media').glob('*'))+list((root/'assets').glob('*.png'))
files += [root/n for n in ('LICENSE','LICENSE-NOTICE.md','CHANGELOG.md','SECURITY.md','TESTING.md') if (root/n).exists()]
ct=(root/'tools/content-types.xml').read_text().replace('</Types>','  <Default Extension="png" ContentType="image/png" />\n  <Default Extension="" ContentType="text/plain" />\n</Types>')
# An extensionless license is optional; use explicit override instead of an empty default extension.
ct=ct.replace('  <Default Extension="" ContentType="text/plain" />\n','  <Override PartName="/extension/LICENSE" ContentType="text/plain" />\n' if (root/'LICENSE').exists() else '')
with zipfile.ZipFile(output,'w',zipfile.ZIP_DEFLATED) as z:
    z.writestr('[Content_Types].xml',ct);z.writestr('extension.vsixmanifest',manifest)
    for f in sorted(files):z.write(f,'extension/'+f.relative_to(root).as_posix())
with zipfile.ZipFile(output) as z:
    assert z.testzip() is None
    assert json.loads(z.read('extension/package.json'))['version']==version
print(output)
