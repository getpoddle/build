import importlib.util
import pathlib
import unittest

spec=importlib.util.spec_from_file_location('triggers',pathlib.Path(__file__).resolve().parents[1]/'scripts/frankfurt-baseline-triggers.py')
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)

class TriggerRecovery(unittest.TestCase):
    def test_inventory(self):
        rows=m.load()
        sql=m.ddl(rows)
        self.assertEqual(len(rows),112)
        self.assertEqual(sum(r['hold_reason'] is None for r in rows),108)
        self.assertEqual(sql.count('CREATE CONSTRAINT TRIGGER '),2)
        self.assertEqual(sql.count('CREATE TRIGGER '),106)
        self.assertTrue(sql.startswith(m.GUARD))
        self.assertNotIn('GRANT EXECUTE',sql)
    def test_reject_unknown_routine(self):
        rows=m.load()
        next(r for r in rows if not r['hold_reason'])['routine']='unknown_function'
        with self.assertRaises(ValueError):m.ddl(rows)
    def test_reject_unreviewed_arguments(self):
        rows=m.load()
        next(r for r in rows if r['arg_count']==1)['arg_count']=2
        with self.assertRaises(ValueError):m.ddl(rows)
    def test_reject_statement_injection(self):
        rows=m.load()
        next(r for r in rows if not r['hold_reason'])['definition']+='; SELECT 1'
        with self.assertRaises(ValueError):m.ddl(rows)
    def test_reject_held_definition(self):
        rows=m.load()
        next(r for r in rows if r['hold_reason'])['definition']='CREATE TRIGGER'
        with self.assertRaises(ValueError):m.ddl(rows)
if __name__=='__main__':unittest.main()
