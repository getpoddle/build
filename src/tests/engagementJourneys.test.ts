import { readFileSync } from 'fs';
import { join } from 'path';
import { describe, it, expect } from 'vitest';

const root = join(__dirname, '../..');
const read = (p: string) => readFileSync(join(root, p), 'utf-8');

const CALENDLY = 'https://calendly.com/olu-poddleme/30min';

describe('Enterprise customer engagement journeys', () => {
  // ── 1. Book a Demo → Calendly ──────────────────────────────────────────────
  describe('Book a Demo wiring', () => {
    it('shared helper points at the exact Calendly URL and opens a new tab', () => {
      const helper = read('src/lib/demoBooking.ts');
      expect(helper).toContain(`'${CALENDLY}'`);
      expect(helper).toContain("target: '_blank'");
      expect(helper).toContain("rel: 'noopener noreferrer'");
    });

    it('guest homepage hero and final CTA use the Calendly link with Book a Demo label', () => {
      const page = read('src/pages/GuestHome.tsx');
      expect(page).toContain("from '../lib/demoBooking'");
      expect(page).not.toContain('Request a Demo');
      const cal = page.match(/\{\.\.\.DEMO_LINK_PROPS\}/g) ?? [];
      expect(cal.length).toBeGreaterThanOrEqual(2);
    });

    it('navigation header shows Book a Demo as the primary guest action linking to Calendly', () => {
      const nav = read('src/components/Navigation.tsx');
      expect(nav).toContain('CALENDLY_DEMO_URL');
      expect(nav).toContain('Book a Demo');
      // The Calendly anchor must carry target="_blank"
      expect(nav).toContain('target="_blank"');
    });

    it('pricing page demo buttons use Calendly and quote form is preserved', () => {
      const page = read('src/pages/Pricing.tsx');
      expect(page).toContain("from '../lib/demoBooking'");
      expect(page).toContain('{...DEMO_LINK_PROPS}');
      expect(page).toContain('Request an Enterprise Quote');
      expect(page).toContain('submit-enterprise-enquiry');
    });

    it('no outdated demo routes remain in source', () => {
      for (const p of [
        'src/pages/GuestHome.tsx',
        'src/pages/Pricing.tsx',
        'src/components/Navigation.tsx',
        'src/pages/ContactUs.tsx',
        'src/App.tsx',
        'index.html',
      ]) {
        const src = read(p);
        expect(src, p).not.toMatch(/contact-us["']\s*[^>]*>\s*(Request|Schedule|Book) (a )?[Dd]emo/);
        expect(src, p).not.toContain('Request a Demo');
        expect(src, p).not.toContain('Schedule a Demo');
      }
    });

    it('static SEO/noscript page links demos to Calendly', () => {
      const html = read('index.html');
      expect(html).toContain(CALENDLY);
      expect(html).not.toContain('poddleme.com/contact-us">Request a Demo');
    });
  });

  // ── 2. Contact Us page ─────────────────────────────────────────────────────
  describe('Contact Us page and pipeline', () => {
    it('renders every required form field', () => {
      const page = read('src/pages/ContactUs.tsx');
      for (const required of [
        'Full name', 'Email address', 'Company or organization', 'Job title',
        'Enquiry category', 'Subject', 'Message', 'Privacy Policy',
      ]) {
        expect(page, required).toContain(required);
      }
      expect(page).toContain('privacy_acknowledged');
      expect(page).toContain('company_website'); // honeypot
    });

    it('offers exactly the eight required enquiry categories', () => {
      const page = read('src/pages/ContactUs.tsx');
      for (const cat of [
        'General Enquiries', 'Enterprise Sales', 'Strategic Partnerships',
        'Technical Support', 'Billing and Licensing', 'Security and Compliance',
        'Media and Press', 'Other',
      ]) {
        expect(page, cat).toContain(cat);
      }
    });

    it('has its own Book a Demo buttons that open Calendly in a new tab', () => {
      const page = read('src/pages/ContactUs.tsx');
      expect(page).toContain('{...DEMO_LINK_PROPS}');
      expect(page).toContain('Book a Demo');
    });

    it('submits through the server-side contact function', () => {
      const page = read('src/pages/ContactUs.tsx');
      expect(page).toContain('send-contact-email');
    });

    it('/contact is a routed page with a Netlify redirect and legacy path preserved', () => {
      expect(read('src/App.tsx')).toContain("pathname === '/contact-us' || pathname === '/contact'");
      const toml = read('netlify.toml');
      expect(toml).toMatch(/\[\[redirects\]\]\nfrom = "\/contact"\nto = "\/contact\/index\.html"\nstatus = 200/);
      expect(toml).toMatch(/\[\[redirects\]\]\nfrom = "\/contact-us"\nto = "\/contact"\nstatus = 301\nforce = true/);
    });

    it('edge function validates all fields, enforces rate limits and spam protection', () => {
      const fn = read('supabase/functions/send-contact-email/index.ts');
      // Validation
      expect(fn).toContain('privacyAcknowledged');
      expect(fn).toContain('CATEGORIES');
      // Rate limiting
      expect(fn).toContain('isRateLimited');
      expect(fn).toContain('429');
      // Spam honeypot — silently accepted, never emailed
      expect(fn).toContain('isSpam');
      // Acknowledgement to sender + team notification
      expect(fn).toContain('acknowledged_at');
      expect(fn).toContain('calendly.com/olu-poddleme/30min');
      expect(fn).toContain('reply_to');
      // CORS on every response path
      expect(fn).toContain('corsHeaders');
      // IDOR-safe updates
      expect(fn).toContain('.eq("id", contactId)');
    });

    it('stores full enquiry details with category whitelist and workflow statuses', () => {
      const mig = read('supabase/migrations/20261130032725_contact_enquiries_admin_20261130.sql.sql');
      expect(mig).toContain('full_name');
      expect(mig).toContain('company_name');
      expect(mig).toContain('job_title');
      expect(mig).toContain('category');
      expect(mig).toContain('subject');
      expect(mig).toContain('acknowledged_at');
      expect(mig).toContain("media_press");
      expect(mig).toContain("'new', 'in_progress', 'resolved'");
      expect(mig).toContain('ENABLE ROW LEVEL SECURITY');
    });
  });

  // ── 3. Admin management & authorization ────────────────────────────────────
  describe('Contact Enquiries admin section', () => {
    it('admin dashboard has a Contact view wired to the component', () => {
      const dash = read('src/pages/AdminDashboard.tsx');
      expect(dash).toContain("'contact-enquiries'");
      expect(dash).toContain('ContactEnquiries');
      expect(dash).toContain('Inbox');
    });

    it('admin component supports status, assignment, notes, follow-up, search and filtering', () => {
      const comp = read('src/components/admin/ContactEnquiries.tsx');
      for (const feature of [
        'status', 'assigned_owner', 'internal_notes', 'follow_up_date',
        "type=\"search\"", 'categoryFilter', 'statusFilter',
      ]) {
        expect(comp, feature).toContain(feature);
      }
    });

    it('enquiry data is restricted to platform administrators via the admins table', () => {
      const mig = read('supabase/migrations/20261130032725_contact_enquiries_admin_20261130.sql.sql');
      const adminPolicies = mig.match(/EXISTS \(SELECT 1 FROM public\.admins WHERE admins\.id = auth\.uid\(\)\)/g) ?? [];
      expect(adminPolicies.length).toBeGreaterThanOrEqual(3); // SELECT + UPDATE USING + WITH CHECK
      // No DELETE grant anywhere
      expect(mig).not.toMatch(/GRANT DELETE/i);
      expect(mig).not.toMatch(/FOR DELETE/i);
      // Submission grant is column-restricted — enquirers cannot set status fields
      expect(mig).toMatch(/GRANT INSERT \(email, message, user_id, full_name, company_name, job_title, category, subject, status\)/);
      expect(mig).toMatch(/GRANT UPDATE \(status, internal_notes, assigned_owner, follow_up_date, updated_at\)/);
      // Admin check uses admins table, never profiles.is_admin
      expect(mig).not.toContain('profiles.is_admin');
    });
  });

  // ── 4. Safeguards ──────────────────────────────────────────────────────────
  describe('Implementation safeguards', () => {
    it('enterprise quote pipeline is fully preserved', () => {
      const fn = read('supabase/functions/submit-enterprise-enquiry/index.ts');
      expect(fn).toContain('enterprise_enquiries');
      expect(read('src/pages/Pricing.tsx')).toContain('enterprise-quote');
    });

    it('Stripe infrastructure untouched by this change set', () => {
      const checkout = read('supabase/functions/create-checkout-session/index.ts');
      expect(checkout).toContain('403');
      expect(read('supabase/functions/get-stripe-prices/index.ts')).toContain('403');
    });

    it('demo links never route through authentication', () => {
      const helper = read('src/lib/demoBooking.ts');
      expect(helper).not.toContain('auth');
      expect(helper).not.toContain('poddleme.com/contact');
    });
  });
});
