import Link from 'next/link';
import { Clock3, FileCheck2, Mail, Phone, ShieldCheck, UserX } from 'lucide-react';
import { PageHeroBackground } from '@/components/ui/PageHeroBackground';
import { siteConfig } from '@/lib/seo/site';
import type { LegalPageContent, LegalParagraph, LegalSection } from '@/lib/legal-pages';

const DISPLAY_PHONE = '+1 (860) 770-9893';

const RELATED_LEGAL_LINKS: { variant: LegalPageContent['variant']; href: string; label: string }[] = [
  { variant: 'terms', href: '/terms-and-conditions', label: 'Terms and Conditions' },
  { variant: 'privacy', href: '/privacy-policy', label: 'Privacy Policy' },
  { variant: 'deletion', href: '/delete-account', label: 'Delete Your Account' },
];

function LegalIcon({ variant }: { variant: LegalPageContent['variant'] }) {
  const Icon = variant === 'privacy' ? ShieldCheck : variant === 'deletion' ? UserX : FileCheck2;

  return (
    <span className="inline-flex h-12 w-12 items-center justify-center rounded-lg border border-brand-gold/30 bg-brand-gold/10 text-brand-gold">
      <Icon size={24} strokeWidth={1.8} aria-hidden="true" />
    </span>
  );
}

function legalText(item: LegalParagraph): string {
  return typeof item === 'string' ? item : `${item.lead} ${item.text}`;
}

/** A paragraph or list item, with an optional bold run-in heading ("Initial term."). */
function LegalRichText({ item }: { item: LegalParagraph }) {
  if (typeof item === 'string') return <>{item}</>;
  return (
    <>
      <strong className="font-semibold text-white">{item.lead}</strong> {item.text}
    </>
  );
}

function LegalParagraphs({ items, className }: { items: LegalParagraph[]; className: string }) {
  return (
    <div className={className}>
      {items.map((item) => (
        <p key={legalText(item)}>
          <LegalRichText item={item} />
        </p>
      ))}
    </div>
  );
}

function LegalSectionBlock({ section }: { section: LegalSection }) {
  return (
    <section
      id={section.id}
      className="scroll-mt-28 rounded-lg border border-white/10 bg-white/[0.035] p-5 sm:p-7"
    >
      <h2 className="text-xl font-semibold tracking-tight text-white sm:text-2xl">
        {section.title}
      </h2>
      <LegalParagraphs items={section.body} className="mt-4 space-y-4 text-base leading-relaxed text-neutral-300" />
      {section.bullets ? (
        <ul className="mt-5 space-y-3 text-base leading-relaxed text-neutral-300">
          {section.bullets.map((item) => (
            <li key={legalText(item)} className="flex gap-3">
              <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-gold" aria-hidden="true" />
              <span>
                <LegalRichText item={item} />
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {section.afterBullets ? (
        <LegalParagraphs
          items={section.afterBullets}
          className="mt-5 space-y-4 text-base leading-relaxed text-neutral-300"
        />
      ) : null}
    </section>
  );
}

export default function LegalPage({ content }: { content: LegalPageContent }) {
  return (
    <div className="bg-brand-dark text-brand-text">
      <section
        aria-labelledby="legal-page-title"
        className="section-hero site-section--reveal relative flex min-h-[52svh] items-end overflow-hidden border-b border-white/5 bg-brand-dark pt-32 pb-12 sm:pt-36 md:pb-16"
      >
        <PageHeroBackground />

        <div className="relative z-10 mx-auto w-full max-w-[1344px] px-4 sm:px-6 lg:px-8">
          <div className="max-w-4xl">
            <div className="mb-6 flex items-center gap-4">
              <LegalIcon variant={content.variant} />
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-brand-gold">
                  {content.eyebrow}
                </p>
                <p className="mt-1 flex items-center gap-2 text-sm text-neutral-400">
                  <Clock3 size={15} aria-hidden="true" />
                  Last updated {content.lastUpdated}
                </p>
              </div>
            </div>

            <h1
              id="legal-page-title"
              className="max-w-4xl text-4xl font-medium leading-tight tracking-tight text-white sm:text-5xl lg:text-6xl"
            >
              {content.title}
            </h1>
            <p className="mt-5 max-w-3xl text-base leading-relaxed text-neutral-300 sm:text-lg">
              {content.description}
            </p>

            <dl className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-3">
              {content.highlights.map((item) => (
                <div
                  key={item.label}
                  className="rounded-lg border border-white/10 bg-black/25 p-4"
                >
                  <dt className="text-[11px] font-semibold uppercase tracking-[0.14em] text-brand-gold">
                    {item.label}
                  </dt>
                  <dd className="mt-2 text-sm leading-relaxed text-neutral-300">{item.value}</dd>
                </div>
              ))}
            </dl>

            {content.action ? (
              <a
                href={content.action.href}
                className="mt-6 inline-flex items-center justify-center gap-2 rounded-full bg-brand-gold px-6 py-3 text-sm font-semibold text-black transition-colors hover:bg-white"
              >
                <Mail size={16} aria-hidden="true" />
                {content.action.label}
              </a>
            ) : null}
          </div>
        </div>
      </section>

      <section className="site-section site-section--reveal legal-page-content-section relative border-b border-white/5 bg-brand-dark py-12 md:py-16">
        <div className="mx-auto grid w-full max-w-[1180px] grid-cols-1 gap-8 px-4 sm:px-6 lg:grid-cols-[280px_minmax(0,1fr)] lg:px-8">
          <aside className="legal-page-sidebar">
            <div className="rounded-lg border border-white/10 bg-white/[0.035] p-4">
              <h2 className="text-sm font-semibold uppercase tracking-[0.14em] text-white">
                On This Page
              </h2>
              <nav aria-label={`${content.title} sections`} className="mt-4 space-y-1">
                {content.sections.map((section) => (
                  <a
                    key={section.id}
                    href={`#${section.id}`}
                    className="block rounded-md px-3 py-1.5 text-[13px] leading-snug text-neutral-400 transition-colors hover:bg-white/5 hover:text-brand-gold"
                  >
                    {section.title.replace(/^\d+\.\s*/, '')}
                  </a>
                ))}
              </nav>
            </div>

            <div className="mt-4 rounded-lg border border-brand-gold/20 bg-brand-gold/10 p-4">
              <p className="text-sm font-semibold text-white">Need help?</p>
              <p className="mt-2 text-sm leading-relaxed text-neutral-300">
                Contact vBiz Me LLC about account, billing, privacy, or legal questions.
              </p>
              <div className="mt-4 space-y-3 text-sm">
                <a
                  href={`mailto:${siteConfig.email}`}
                  className="flex items-center gap-2 text-neutral-300 transition-colors hover:text-brand-gold"
                >
                  <Mail size={15} aria-hidden="true" />
                  <span className="break-all">{siteConfig.email}</span>
                </a>
                <a
                  href={`tel:${siteConfig.phone}`}
                  className="flex items-center gap-2 text-neutral-300 transition-colors hover:text-brand-gold"
                >
                  <Phone size={15} aria-hidden="true" />
                  <span>{DISPLAY_PHONE}</span>
                </a>
              </div>
            </div>
          </aside>

          <article className="space-y-5">
            {content.sections.map((section) => (
              <LegalSectionBlock key={section.id} section={section} />
            ))}

            <div className="rounded-lg border border-white/10 bg-white/[0.035] p-5 sm:p-7">
              <h2 className="text-xl font-semibold tracking-tight text-white sm:text-2xl">
                Related Legal Pages
              </h2>
              <p className="mt-3 text-base leading-relaxed text-neutral-300">
                Review the other legal pages that apply to vBiz Me LLC.
              </p>
              <div className="mt-5 flex flex-wrap gap-3">
                {RELATED_LEGAL_LINKS.filter((link) => link.variant !== content.variant).map((link) => (
                  <Link
                    key={link.href}
                    href={link.href}
                    className="inline-flex items-center justify-center rounded-full border border-brand-gold/35 bg-brand-gold/10 px-5 py-2.5 text-sm font-semibold text-brand-gold transition-colors hover:bg-brand-gold hover:text-black"
                  >
                    {link.label}
                  </Link>
                ))}
              </div>
            </div>
          </article>
        </div>
      </section>
    </div>
  );
}
