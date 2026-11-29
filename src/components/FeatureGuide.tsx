import { useState } from 'react';
import { ChevronDown, ChevronUp, HelpCircle, Link2 } from 'lucide-react';
import { guideFor } from '../lib/featureGuides';

interface Props {
  /** Feature guide id from featureGuides.ts. */
  guideId: string;
  /** Compact single-line variant rendered beneath page headings. */
  variant?: 'short' | 'full';
  /** Where the "How this works" links should navigate. */
  onNavigate?: (page: string) => void;
}

/**
 * Reusable contextual guidance: a one-sentence explanation by default, with
 * an expandable "How this works" section, connections to related features and
 * explicit distinctions from similar-sounding features. Collapsed by default;
 * keyboard-operable; no modals, banners or permanent panels.
 */
export default function FeatureGuide({ guideId, variant = 'short', onNavigate }: Props) {
  const guide = guideFor(guideId);
  const [open, setOpen] = useState(false);

  if (!guide) return null;

  const accent = 'var(--signal, #6d28d9)';
  const secondary = 'var(--app-text-secondary, #64748b)';

  return (
    <div className="text-sm">
      <div className="flex items-start gap-2">
        <HelpCircle className="w-4 h-4 mt-0.5 flex-shrink-0" style={{ color: accent }} aria-hidden="true" />
        <p className="flex-1" style={{ color: secondary, lineHeight: 1.5 }}>{guide.what}</p>
        {variant === 'full' && (
          <button
            type="button"
            onClick={() => setOpen(o => !o)}
            aria-expanded={open}
            aria-label={open ? 'Hide how this works' : 'Show how this works'}
            className="flex items-center gap-1 text-xs font-semibold px-2 py-1 rounded flex-shrink-0"
            style={{ border: '1px solid var(--app-border, #e2e8f0)', color: accent, background: 'transparent' }}
          >
            How this works
            {open ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
          </button>
        )}
      </div>

      {variant === 'full' && open && (
        <div
          className="mt-3 p-4 rounded-lg space-y-4 text-sm"
          style={{ border: '1px solid var(--app-border, #e2e8f0)', background: 'var(--app-bg-subtle, rgba(109,40,217,0.04))' }}
        >
          <div>
            <p className="text-xs font-bold uppercase tracking-wide mb-1" style={{ color: accent }}>Why it matters</p>
            <p style={{ color: secondary, lineHeight: 1.5 }}>{guide.why}</p>
          </div>
          <div>
            <p className="text-xs font-bold uppercase tracking-wide mb-1" style={{ color: accent }}>How it works</p>
            <ul className="list-disc pl-4 space-y-1">
              {guide.details.how.map((h, i) => <li key={i} style={{ color: secondary, lineHeight: 1.5 }}>{h}</li>)}
            </ul>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <p className="text-xs font-bold uppercase tracking-wide mb-1" style={{ color: accent }}>When to use it</p>
              <p style={{ color: secondary, lineHeight: 1.5 }}>{guide.when}</p>
            </div>
            <div>
              <p className="text-xs font-bold uppercase tracking-wide mb-1" style={{ color: accent }}>What it requires</p>
              <p style={{ color: secondary, lineHeight: 1.5 }}>{guide.requires}</p>
            </div>
          </div>
          <div>
            <p className="text-xs font-bold uppercase tracking-wide mb-1" style={{ color: accent }}>What happens next</p>
            <p style={{ color: secondary, lineHeight: 1.5 }}>{guide.next}</p>
          </div>
          {guide.distinguishes && guide.distinguishes.length > 0 && (
            <div>
              <p className="text-xs font-bold uppercase tracking-wide mb-1" style={{ color: accent }}>How this differs</p>
              <ul className="space-y-1">
                {guide.distinguishes.map(d => (
                  <li key={d.other} style={{ color: secondary, lineHeight: 1.5 }}>
                    <span className="font-semibold" style={{ color: 'var(--app-text-primary)' }}>{d.other}:</span> {d.note}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {guide.details.connects.length > 0 && onNavigate && (
            <div>
              <p className="text-xs font-bold uppercase tracking-wide mb-1.5" style={{ color: accent }}>Connects to</p>
              <div className="flex flex-wrap gap-1.5">
                {guide.details.connects.map(c => {
                  const target = guideFor(c);
                  if (!target) return null;
                  return (
                    <button
                      key={c}
                      type="button"
                      onClick={() => onNavigate(c)}
                      className="flex items-center gap-1 text-xs font-semibold px-2.5 py-1.5 rounded"
                      style={{ border: `1px solid ${accent}`, color: accent, background: 'transparent' }}
                    >
                      <Link2 className="w-3 h-3" />
                      {target.id.replace(/-/g, ' ').replace(/\b\w/g, m => m.toUpperCase())}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
