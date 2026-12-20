import importlib.util
import pathlib
import unittest
root=pathlib.Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('baseline',root/'scripts/frankfurt-baseline.py')
m=importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)

class BaselineTests(unittest.TestCase):
    def test_exact_export_inventory(self):
        tables,enums=m.load()
        self.assertEqual(len(tables),159)
        self.assertEqual(sum(len(t['columns']) for t in tables),1411)
        self.assertEqual(len(enums),2)
        self.assertTrue(all(t['rls'] for t in tables))
        self.assertEqual({k:len(v) for k,v in m.expected(tables,enums).items()},
          {'table':159,'enum':2,'default':568,'constraint':657,'index':230})
        sql=m.make_sql(tables,enums)
        self.assertIn("current_database() <> 'frankfurt_baseline_test'",sql)
        self.assertEqual(sql.count('ENABLE ROW LEVEL SECURITY;'),159)
        self.assertEqual(sql.count('SEQUENCE NAME'),3)
        self.assertIn('MAXVALUE 9223372036854775807',sql)
        self.assertNotIn('MAXVALUE 9223372036854776000',sql)

    def test_blocks_unreviewed_sql(self):
        for x in ["0; DROP TABLE profiles", "net.http_post('https://invalid')", "some_function()"]:
            with self.assertRaises(ValueError): m.default_sql(x)
        for x in ["CHECK (true); DROP TABLE profiles", "CHECK (true) -- text", "CHECK (x='https://invalid')"]:
            with self.assertRaises(ValueError): m.expression(x)

    def test_quoted_regex_stays_literal(self):
        v="CHECK ((storage_path ~ '^[0-9a-f-]{36}\\.[a-z0-9]+$'::text))"
        self.assertIn("CHECK",m.expression(v))

if __name__=='__main__': unittest.main()
