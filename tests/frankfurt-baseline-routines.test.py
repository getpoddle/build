#!/usr/bin/env python3
"""Offline inventory, wrapper validation and replay safety tests."""
import copy
import hashlib
import importlib.util
import pathlib
import unittest

spec = importlib.util.spec_from_file_location('routines', pathlib.Path(__file__).resolve().parents[1] / 'scripts/frankfurt-baseline-routines.py')
routines = importlib.util.module_from_spec(spec)
spec.loader.exec_module(routines)

class RoutineTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.rows = routines.load()
        cls.sample = next(r for r in cls.rows if not r['held'])

    def changed(self, definition):
        row = copy.deepcopy(self.sample)
        row.update(definition=definition, sha256=hashlib.sha256(definition.encode()).hexdigest(), bytes=len(definition.encode()))
        return row

    def test_inventory(self):
        self.assertEqual(len(self.rows),324)
        self.assertEqual(sum(r['held'] for r in self.rows),11)
        self.assertEqual(sum(r['security_definer'] for r in self.rows),273)

    def test_hash_mismatch(self):
        row = dict(self.sample, definition=self.sample['definition']+' ')
        with self.assertRaises(ValueError): routines.checked(row)

    def test_no_held_definitions(self):
        for row in self.rows:
            if row['held']:
                self.assertIsNone(row['definition'])
                with self.assertRaises(ValueError): routines.checked(row)

    def test_reject_additional_statement(self):
        for d in [self.sample['definition']+'; SELECT 1;',
                  self.sample['definition'].replace('AS $function$', 'AS $function$dummy$function$; SELECT 1; AS $function$',1)]:
            with self.assertRaises(ValueError): routines.checked(self.changed(d))

    def test_refuse_external_literals(self):
        d = self.sample['definition'].replace('AS $function$', 'AS $function$\n-- https://example.invalid\n',1)
        with self.assertRaises(ValueError): routines.checked(self.changed(d))

    def test_refuse_header_attribute(self):
        d = self.sample['definition'].replace('AS $function$', ' SET role TO another_role\nAS $function$',1)
        with self.assertRaises(ValueError): routines.checked(self.changed(d))

    def test_replay_is_guarded(self):
        sql = routines.sql(self.rows)
        self.assertTrue(sql.startswith(routines.GUARD))
        self.assertIn("current_database() <> 'frankfurt_baseline_test'",sql)
        self.assertIn('ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;',sql)
        self.assertIn('REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC, anon, authenticated, service_role;',sql)
        self.assertEqual(sql.count('CREATE OR REPLACE FUNCTION public.'),313)
        self.assertTrue(sql.endswith('SET check_function_bodies=on;\n'))

if __name__ == '__main__': unittest.main()
