'use client';

import type { LucideIcon } from 'lucide-react';
import {
  ArrowRight,
  BellRing,
  BookUser,
  Building2,
  CalendarDays,
  ChartColumnIncreasing,
  Crown,
  Handshake,
  Headset,
  MonitorPlay,
  Palette,
  RefreshCw,
  Rocket,
  Search,
  Share2,
  Smartphone,
  UserRoundPlus,
} from 'lucide-react';
import { GlowCard, MagneticButton } from '@/components/InteractiveElements';
import {
  SectionRevealRoot,
  SectionRevealGrid,
  SectionRevealStaggerList,
  RevealGridItem,
  getThreeColumnGridDirection,
  getGridStaggerForColumns,
  BANNER_REVEAL_STAGGER,
} from '@/components/animations/reveal';
import { PageHeroBackground } from '@/components/ui/PageHeroBackground';
import { YouTubeHeroBackground } from '@/components/ui/YouTubeHeroBackground';
import { PRICING_HERO_YOUTUBE_VIDEO_ID } from '@/lib/site-assets';
import { SectionEyebrow } from '@/components/ui/SectionEyebrow';
import { renderHighlightedText } from '@/lib/text-highlight';

/** Stripe payment links for each plan's button. */
const PAYMENT_URLS = {
  professional: 'https://buy.stripe.com/28E8wP2Zjge0fYv2iGcjS0f',
  concierge: 'https://buy.stripe.com/3cI14n43n2nabIf6yWcjS0d',
  corporate: 'https://buy.stripe.com/eVqdR98jD8Ly13B6yWcjS0e',
} as const;

type Plan = {
  title: string;
  icon: LucideIcon;
  /** Price line, e.g. "$9.99"; omitted for custom pricing. */
  price?: string;
  /** Small line under the price. */
  priceNote: string;
  customPrice?: string;
  description: string;
  buttonText: string;
  url: string;
  featured?: boolean;
};

const PLANS: Plan[] = [
  {
    title: 'Professional',
    icon: Rocket,
    price: '$9.99',
    priceNote: 'one-time setup + $8/month',
    description: 'Build and customize your vCard',
    buttonText: 'Get Started',
    url: PAYMENT_URLS.professional,
  },
  {
    title: 'Professional Concierge',
    icon: Crown,
    price: '$99.00',
    priceNote: 'one-time setup + $8/month',
    description: 'We build your vCard, organize your content and set up your intro video or logo animation',
    buttonText: 'Request Concierge Setup',
    url: PAYMENT_URLS.concierge,
    featured: true,
  },
  {
    title: 'Corporate',
    icon: Building2,
    customPrice: 'Custom Pricing',
    priceNote: 'Determined after an interview with your company',
    description:
      'Employee vCards, company branding, admin dashboard, team permissions, card reassignment, advanced analytics, CRM integration options, onboarding and training',
    buttonText: 'Schedule a Consultation',
    url: PAYMENT_URLS.corporate,
  },
];

type IncludedFeature = { title: string; description: string; icon: LucideIcon };

const INCLUDED_FEATURES: IncludedFeature[] = [
  {
    title: 'Video-First vCard',
    description: 'Interactive card on phones. Streamlined website on desktops.',
    icon: MonitorPlay,
  },
  {
    title: 'Save Contact + CRM',
    description: 'Autofill captures new leads in real time.',
    icon: UserRoundPlus,
  },
  {
    title: 'Return-Visit Alerts',
    description: 'Get an email or text when a saved contact returns.',
    icon: BellRing,
  },
  {
    title: 'One-on-One Booking',
    description: 'Let prospects book with confirmations and meeting links.',
    icon: CalendarDays,
  },
  {
    title: 'Canva + Custom Branding',
    description: 'Create media and customize colors, backgrounds and music.',
    icon: Palette,
  },
  {
    title: 'Share Anywhere',
    description: 'Share by QR code or link. Add to Apple or Google Wallet.',
    icon: Share2,
  },
  {
    title: 'Update Notifications',
    description: 'Notify opted-in contacts when your vCard changes.',
    icon: RefreshCw,
  },
  {
    title: 'Engagement Analytics',
    description: 'See how visitors interact with your card.',
    icon: ChartColumnIncreasing,
  },
  {
    title: 'CRM Follow-Ups',
    description: 'Send thank-yous, birthday wishes and follow-ups with media.',
    icon: Handshake,
  },
  {
    title: 'Guestbook + Contact Tools',
    description: 'Collect notes and add review, payment and social links.',
    icon: BookUser,
  },
  {
    title: 'Search Visibility',
    description: 'Search-optimized vCards and vBiz Me Connect directory.',
    icon: Search,
  },
  {
    title: 'Mobile Convenience',
    description: 'Install as a web app. Choose language and light or dark mode.',
    icon: Smartphone,
  },
];

function PlanIcon({ icon: Icon, featured }: { icon: LucideIcon; featured?: boolean }) {
  return (
    <span
      className={`flex h-16 w-16 items-center justify-center rounded-full border ${
        featured
          ? 'border-brand-gold/60 bg-brand-gold/15 shadow-[0_0_24px_rgba(212,175,55,0.25)]'
          : 'border-brand-gold/30 bg-white/[0.04]'
      }`}
      aria-hidden="true"
    >
      <Icon className="text-brand-gold" size={28} strokeWidth={1.75} />
    </span>
  );
}

export default function Pricing() {
  const planStagger = getGridStaggerForColumns(3);

  return (
    <div className="bg-brand-dark">
      {/* Video banner only */}
      <section
        aria-labelledby="pricing-hero-title"
        className="section-hero section-hero--video-bg site-section--reveal relative pb-10 md:pb-12 flex flex-col bg-brand-dark"
      >
        <YouTubeHeroBackground videoId={PRICING_HERO_YOUTUBE_VIDEO_ID} title="Pricing background video" />
        <PageHeroBackground overVideo />
        <div className="absolute top-1/3 left-1/2 -translate-x-1/2 w-[1000px] h-[500px] bg-brand-gold/10 blur-[150px] rounded-full z-0 pointer-events-none" />

        <div className="max-w-[1344px] mx-auto px-4 sm:px-6 lg:px-8 relative z-10 w-full">
          <SectionRevealRoot viewport="header" simultaneous={false} replayOnNavigate>
            <div className="page-hero-video-content max-w-4xl mx-auto">
              <SectionRevealStaggerList
                stagger={BANNER_REVEAL_STAGGER.ITEM}
                delayChildren={BANNER_REVEAL_STAGGER.DELAY_CHILDREN}
                className="flex flex-col items-center text-center"
              >
                <RevealGridItem
                  direction="up"
                  distance="MD"
                  scaleOnUp={false}
                  className="w-full flex justify-center mb-4"
                >
                  <SectionEyebrow label="Transparent Pricing" variant="hero" />
                </RevealGridItem>

                <RevealGridItem direction="up" distance="MD" scaleOnUp={false} className="w-full mb-4">
                  <h1
                    id="pricing-hero-title"
                    className="text-5xl md:text-7xl font-sans font-medium text-white tracking-tight leading-[1.1] text-center"
                  >
                    {renderHighlightedText('Find the Right Plan', ['Plan'])}
                  </h1>
                </RevealGridItem>

                <RevealGridItem direction="up" distance="MD" scaleOnUp={false} className="w-full max-w-3xl">
                  <p
                    data-banner-description
                    className="text-lg md:text-xl text-neutral-200 font-normal leading-relaxed text-center"
                  >
                    Explore flexible plans for every budget, with discounts, expanded features, and dedicated support
                    tailored to your needs.
                  </p>
                </RevealGridItem>
              </SectionRevealStaggerList>
            </div>
          </SectionRevealRoot>
        </div>
      </section>

      {/* Plans */}
      <section
        aria-label="vBiz Me plans"
        className="site-section site-section--reveal relative pt-4 pb-12 md:pb-16 bg-brand-dark"
      >
        <div className="max-w-[1344px] mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
          <SectionRevealRoot viewport="content" simultaneous={false} replayOnNavigate>
            <SectionRevealGrid
              className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-stretch font-sans"
              stagger={planStagger}
              delayChildren={0.06}
            >
              {PLANS.map((plan, index) => (
                <RevealGridItem
                  key={plan.title}
                  direction={getThreeColumnGridDirection(index)}
                  distance="MD"
                  scaleOnUp={false}
                  className={`h-full ${plan.featured ? 'pricing-card--popular' : ''}`}
                >
                  <GlowCard
                    glowColor={plan.featured ? 'rgba(212,175,55,0.22)' : 'rgba(255,255,255,0.12)'}
                    className={`pricing-card__surface relative flex h-full flex-col items-center overflow-hidden rounded-[2.5rem] border px-6 py-8 text-center transition-all duration-300 md:px-8 md:py-10 ${
                      plan.featured
                        ? 'border-brand-gold/50 bg-gradient-to-b from-brand-gold/10 to-transparent shadow-[0_20px_50px_rgba(212,175,55,0.15)] lg:-translate-y-4'
                        : 'border-white/10 hover:border-white/20'
                    }`}
                  >
                    <PlanIcon icon={plan.icon} featured={plan.featured} />
                    <h2 className="mt-5 text-2xl md:text-[1.7rem] font-medium tracking-tight text-white">
                      {plan.title}
                    </h2>

                    <div className="mt-5 w-full border-y border-brand-gold/20 py-5">
                      {plan.customPrice ? (
                        <p className="text-4xl md:text-[2.75rem] font-medium leading-tight tracking-tight text-white">
                          {plan.customPrice}
                        </p>
                      ) : (
                        <p className="text-5xl md:text-6xl font-medium leading-none tracking-tight text-white">
                          {plan.price}
                        </p>
                      )}
                      <p className="mt-3 text-sm md:text-base font-medium text-brand-gold">{plan.priceNote}</p>
                    </div>

                    <p className="mt-6 flex-1 text-base leading-relaxed font-light text-neutral-300">
                      {plan.description}
                    </p>

                    {/* Wrapped: the glow card colours its direct children, which would turn the gold button's text white. */}
                    <div className="mt-8 w-full">
                      <MagneticButton
                        href={plan.url}
                        className={`flex h-14 w-full items-center justify-center gap-2 rounded-2xl px-4 text-sm font-semibold tracking-wide transition-all duration-300 ${
                          plan.featured
                            ? 'bg-brand-gold text-black hover:bg-white shadow-[0_0_20px_rgba(212,175,55,0.3)] hover:shadow-[0_0_30px_rgba(255,255,255,0.5)]'
                            : 'bg-white/5 text-white border border-white/10 hover:bg-brand-gold hover:text-black hover:border-brand-gold'
                        }`}
                      >
                        {plan.buttonText}
                        <ArrowRight size={16} />
                      </MagneticButton>
                    </div>
                  </GlowCard>
                </RevealGridItem>
              ))}
            </SectionRevealGrid>
          </SectionRevealRoot>
        </div>
      </section>

      {/* Included with Professional & Concierge */}
      <section
        aria-labelledby="pricing-included-title"
        className="site-section site-section--reveal relative pt-8 pb-12 md:pt-12 md:pb-16 bg-brand-dark"
      >
        <div className="max-w-[1344px] mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
          <SectionRevealRoot viewport="content" simultaneous={false} replayOnNavigate>
            <RevealGridItem direction="up" distance="MD" scaleOnUp={false}>
              <div className="mb-10 flex items-center gap-4 md:mb-12 md:gap-6">
                <span className="h-px flex-1 bg-gradient-to-r from-transparent to-brand-gold/60" aria-hidden="true" />
                <h2
                  id="pricing-included-title"
                  className="text-center text-2xl md:text-4xl font-medium tracking-tight text-white"
                >
                  {renderHighlightedText('Included with Professional & Concierge', ['Professional & Concierge'])}
                </h2>
                <span className="h-px flex-1 bg-gradient-to-l from-transparent to-brand-gold/60" aria-hidden="true" />
              </div>
            </RevealGridItem>

            <SectionRevealGrid
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 md:gap-5"
              stagger={getGridStaggerForColumns(3)}
              delayChildren={0.1}
            >
              {INCLUDED_FEATURES.map(({ title, description, icon: Icon }, index) => (
                <RevealGridItem
                  key={title}
                  direction={getThreeColumnGridDirection(index % 3)}
                  distance={160}
                  scaleOnUp={false}
                  className="h-full"
                >
                  <GlowCard
                    glowColor="rgba(212,175,55,0.16)"
                    className="flex h-full items-start gap-4 rounded-[1.75rem] border border-white/10 px-5 py-5 transition-colors duration-300 hover:border-brand-gold/40 md:px-6 md:py-6"
                  >
                    <span
                      className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-brand-gold/30 bg-brand-gold/10"
                      aria-hidden="true"
                    >
                      <Icon className="text-brand-gold" size={24} strokeWidth={1.75} />
                    </span>
                    <div className="min-w-0 border-l border-brand-gold/25 pl-4 text-left">
                      <h3 className="text-lg font-semibold leading-snug tracking-tight text-white">{title}</h3>
                      <p className="mt-1.5 text-[0.95rem] leading-relaxed font-light text-neutral-300">{description}</p>
                    </div>
                  </GlowCard>
                </RevealGridItem>
              ))}
            </SectionRevealGrid>

            {/* Optional add-on */}
            <RevealGridItem direction="up" distance="MD" scaleOnUp={false} className="mt-8 md:mt-10">
              <GlowCard
                glowColor="rgba(212,175,55,0.2)"
                className="flex flex-col items-center gap-4 rounded-[2rem] border border-brand-gold/35 bg-gradient-to-r from-brand-gold/10 via-transparent to-brand-gold/10 px-6 py-5 text-center sm:flex-row sm:text-left md:px-8"
              >
                <span
                  className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-brand-gold text-black shadow-[0_0_20px_rgba(212,175,55,0.35)]"
                  aria-hidden="true"
                >
                  <Headset size={22} strokeWidth={2} />
                </span>
                <p className="text-base md:text-lg leading-relaxed text-neutral-300 sm:border-l sm:border-brand-gold/30 sm:pl-5">
                  <span className="font-semibold text-white">Optional paid add-on: AI Assistant</span>{' '}
                  <span className="font-light">for calls, emails, texts and questions</span>
                </p>
              </GlowCard>
            </RevealGridItem>
          </SectionRevealRoot>
        </div>
      </section>
    </div>
  );
}
