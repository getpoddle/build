#!/usr/bin/env python3
import importlib.util
import pathlib
import unittest

spec=importlib.util.spec_from_file_location('dependent',pathlib.Path(__file__).resolve().parents[1]/'scripts/frankfurt-baseline-dependent-policies.py')
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)

class DependentPolicies(unittest.TestCase):
    def test_inventory(self):
        rows=m.load()
        sql=m.ddl(rows)
        self.assertEqual(len(rows),80)
        self.assertEqual(sql.count('CREATE POLICY '),80)
        self.assertTrue(sql.startswith(m.GUARD))
        self.assertNotIn('GRANT SELECT',sql)
    def test_held_or_unknown_dependency(self):
        for name in ['get_supabase_anon_key','unknown_function']:
            row=dict(m.load()[0],dependent_functions=[name])
            with self.assertRaises(ValueError): m.ddl([row])
    def test_unreviewed_function_not_allowed(self):
        row=dict(m.load()[0],qual='get_supabase_anon_key() IS NOT NULL')
        with self.assertRaises(ValueError): m.ddl([row])
    def test_reject_held_policy(self):
        with self.assertRaises(ValueError):m.ddl([dict(m.load()[0],held=True)])
if __name__=='__main__':unittest.main()
