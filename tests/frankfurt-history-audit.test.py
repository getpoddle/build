import importlib.util
import pathlib
import tempfile
import unittest

root=pathlib.Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('audit',root/'scripts/frankfurt-history-audit.py')
audit=importlib.util.module_from_spec(spec)
spec.loader.exec_module(audit)

class AuditTests(unittest.TestCase):
    def test_inventory(self):
        rows=audit.load_manifest(root/'docs/frankfurt-history')
        self.assertEqual(len(rows),549)
        self.assertEqual(sum(r['match']=='decoded' for r in rows),427)
        self.assertEqual(sum(r['match']=='exact' for r in rows),28)
        self.assertEqual(sum(r['match']=='unresolved' for r in rows),94)
        self.assertEqual(rows[0]['version'],'20260129135215')
        sql=audit.make_query(rows)
        self.assertIn('FULL JOIN actual',sql)
        self.assertIn('history_drift',sql)
        self.assertIn('unexpected_live_version',sql)
        self.assertNotIn('UPDATE supabase_migrations',sql)
        self.assertNotIn('DELETE FROM supabase_migrations',sql)

    def test_duplicate_version_fails_closed(self):
        p=root/'docs/frankfurt-history/manifest-01.tsv'
        lines=p.read_text().splitlines()
        with tempfile.TemporaryDirectory() as work:
            folder=pathlib.Path(work)
            (folder/'manifest-01.tsv').write_text('\n'.join([lines[0],lines[1],lines[1]])+'\n')
            with self.assertRaises(ValueError):
                audit.load_manifest(folder)

    def test_unresolved_cannot_claim_source(self):
        with tempfile.TemporaryDirectory() as work:
            folder=pathlib.Path(work)
            lines=(root/'docs/frankfurt-history/manifest-01.tsv').read_text().splitlines()
            fields=lines[1].split('\t')
            fields[-1]='supabase/migrations/fake.sql'
            (folder/'manifest-01.tsv').write_text(lines[0]+'\n'+'\t'.join(fields)+'\n')
            with self.assertRaises(ValueError):
                audit.load_manifest(folder)

if __name__=='__main__': unittest.main()
