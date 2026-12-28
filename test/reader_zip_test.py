"""No official clients, real work directories or private content in these tests."""
from pathlib import Path
import os
import sys
import tempfile
import unittest
import zipfile
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
import reader_build as runner
from reader_zip import ART, Blocked, MIB, inspect_zip, pack_h5

NODE = sys.argv.pop(1)

class PackageTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.base = Path(temp.name).resolve()
        self.work = self.base/'sample'
        self.path = self.base/'test.zip'
        self.files = {
            'index.html':b'<meta name="viewport" content="width=device-width"><link href="./reader.css">'
                         b'<main id="opening">sample</main><script defer src="./boot.js"></script>'
                         b'<script defer src="./reader.js"></script>',
            'boot.js':b'void 0;', 'reader.js':b'const path="assets/r1.jpg";',
            'reader.css':b'body{background:url(assets/r1.jpg)}',
            'fonts/reader.woff':b'wOFF'+bytes(4)+(12).to_bytes(4,'big'),
            **{name:b'\xff\xd8\xff\xd9' for name in ART},
        }

    def create(self,dest):
        for name,data in self.files.items():
            item = self.work/name
            item.parent.mkdir(parents=True,exist_ok=True)
            item.write_bytes(data)
        pack_h5(self.work,dest)

    def blocked(self,code):
        self.create(self.path)
        with self.assertRaisesRegex(Blocked,code):
            inspect_zip(self.path,'xhs',NODE)

    def test_repeatable(self):
        self.create(self.path)
        other = self.base/'next.zip'
        self.create(other)
        self.assertEqual(self.path.read_bytes(),other.read_bytes())
        self.assertEqual(inspect_zip(other,'xhs',NODE)[0]['entries'],11)

    def test_missing_picture(self):
        del self.files[ART[-1]]
        self.blocked('MISSING_FILE')

    def test_case_sensitive_reference(self):
        self.files['reader.js'] = b'const path="assets/R1.jpg";'
        self.blocked('REFERENCE_MISSING')

    def test_script_syntax(self):
        self.files['reader.js'] = b'function broken( {'
        self.blocked('SCRIPT_SYNTAX')

    def test_inline_script(self):
        self.files['index.html'] += b'<script>void 0</script>'
        self.blocked('SCRIPT_EXTERNAL')

    def test_non_business_file(self):
        self.files['state.json'] = b'{}'
        self.blocked('UNEXPECTED_FILE')

    def test_sensitive_content(self):
        self.files['boot.js'] = b'const password="fixture";'
        self.blocked('SENSITIVE_CONTENT')

    def test_unsafe_path(self):
        with zipfile.ZipFile(self.path,'w') as z:
            z.writestr('../file',b'x')
        with self.assertRaisesRegex(Blocked,'UNSAFE_ENTRY'):
            inspect_zip(self.path,'xhs',NODE)

    def test_zip_limit(self):
        with zipfile.ZipFile(self.path,'w') as z:
            z.writestr(ART[0],bytes(10*MIB))
        with self.assertRaisesRegex(Blocked,'ZIP_SIZE'):
            inspect_zip(self.path,'xhs',NODE)

    def test_unpacked_limit(self):
        self.files[ART[0]]=bytes(30*MIB)
        self.blocked('UNPACKED_LIMIT')

    def test_entry_limit(self):
        with zipfile.ZipFile(self.path,'w') as z:
            for i in range(2001):
                z.writestr(str(i),b'x')
        with self.assertRaisesRegex(Blocked,'ENTRY_LIMIT'):
            inspect_zip(self.path,'xhs',NODE)

    def test_partial_and_stale(self):
        def build(directory,target):
            if target=='douyin':
                raise Blocked('SIMULATED_DY_FAILURE')
            folder = directory/target
            folder.mkdir()
            self.create(folder/'pending.zip')
            return inspect_zip(folder/'pending.zip',target,NODE)[0]
        with patch.object(runner,'ROOT',self.base),patch.object(runner,'HOME',self.base/'runs-home'), \
             patch.object(runner,'build',build),patch.object(runner,'NODE',NODE), \
             patch.object(runner,'versions',return_value={}),patch.object(runner,'frozen_inputs',return_value={}), \
             patch.dict(os.environ,MULTIPLAY_DOUYIN_LOCAL='1'):
            pair = runner.operate('build',['douyin','xhs'])
            self.assertEqual([item['status'] for item in pair],['blocked','ok'],pair)
            self.assertEqual(pair[0]['code'],'SIMULATED_DY_FAILURE')
            rid = pair[1]['runId']
            self.assertEqual(runner.operate('check',['xhs'],run_id=rid)[0]['status'],'ok')
            self.files['reader.js'] = b'const path = "assets/R1.jpg";'
            self.assertEqual(runner.operate('build',['xhs'])[0]['code'],'REFERENCE_MISSING')
            self.assertEqual(runner.operate('check',['xhs'],run_id=rid)[0]['code'],'SUPERSEDED')
            self.assertEqual(runner.operate('check',['xhs'])[0]['code'],'BUILD_BLOCKED')

if __name__=='__main__':
    unittest.main()
