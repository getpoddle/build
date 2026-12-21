import importlib.util,pathlib,unittest
spec=importlib.util.spec_from_file_location('managed',pathlib.Path(__file__).resolve().parents[1]/'scripts/frankfurt-baseline-managed.py')
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class ManagedTests(unittest.TestCase):
    def test_inventory(self):
        p,t,b=m.load();s=m.ddl(p,t,b)
        self.assertEqual(s.count('CREATE POLICY '),14)
        self.assertEqual(s.count('CREATE TRIGGER '),2)
        self.assertEqual(s.count('INSERT INTO storage.buckets VALUES'),5)
        self.assertIn('Refusing managed fixture outside disposable baseline',s)
        self.assertNotIn('EXECUTE FUNCTION storage.',s)
    def test_bucket_private(self):
        p,t,b=m.load();next(x for x in b if x['id']=='decision-evidence')['public']=True
        with self.assertRaises(ValueError):m.ddl(p,t,b)
    def test_injected_policy(self):
        p,t,b=m.load();p[0]['qual']='true; SELECT 1'
        with self.assertRaises(ValueError):m.ddl(p,t,b)
    def test_unexpected_auth_trigger(self):
        p,t,b=m.load();next(x for x in t if x['schema']=='auth')['definition']+='; SELECT 1'
        with self.assertRaises(ValueError):m.ddl(p,t,b)
if __name__=='__main__':unittest.main()
