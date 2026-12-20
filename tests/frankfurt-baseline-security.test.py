import importlib.util
import pathlib
import unittest
root=pathlib.Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('security',root/'scripts/frankfurt-baseline-security.py')
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)

class SecurityLayerTests(unittest.TestCase):
    def test_scoped_review_inventory(self):
        p,v=m.load()
        self.assertEqual(len(p),225)
        self.assertEqual(len(v),2)
        ddl=m.sql(p,v)
        self.assertEqual(ddl.count('CREATE POLICY '),225)
        self.assertEqual(ddl.count('WITH (security_invoker=true)'),2)
        self.assertTrue(all('auth.uid()' in x['definition'] for x in v))
        self.assertNotIn('GRANT SELECT',ddl)

    def test_blocks_unreviewed_expressions(self):
        for x in ['true; DROP TABLE profiles','net.http_post(\'https://invalid\')','some_public_function()','(true) -- text']:
            with self.assertRaises(ValueError): m.checked(x,m.POLICY_CALLS)

    def test_blocks_non_invoker_view(self):
        p,v=m.load()
        v[0]['options']=[]
        with self.assertRaises(ValueError): m.sql(p,v)

if __name__=='__main__': unittest.main()
