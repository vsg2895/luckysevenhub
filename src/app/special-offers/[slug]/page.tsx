import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { getSpecialOffer, getBonusCategory } from '@/lib/api'
import { buildBreadcrumbSchema, buildWebPageSchema, breadcrumbIdFor, jsonLdScript, SHARE_IMAGES } from '@/lib/seo'
import { resolveImageUrl } from '@/lib/images'
import BonusTerms from '@/components/BonusTerms'
import { Stars } from '@/components/CasinoCard'
import { OfferRow } from '@/components/BonusBoard'
import { COPY } from '@/constants/copy'
import { SITE_URL } from '@/lib/config'
import OfferVisitTracker from '@/components/OfferVisitTracker'

const SITE_NAME = process.env.NEXT_PUBLIC_SITE_NAME ?? ''

/** `sizes` for the page-wide banner: the 90rem container less its 16 / 24 / 32px gutters, as on winpalack. */
const BANNER_SIZES =
  '(min-width: 1504px) 1440px, (min-width: 1024px) calc(100vw - 4rem), (min-width: 640px) calc(100vw - 3rem), calc(100vw - 2rem)'

type Props = { params: Promise<{ slug: string }> }

/*
 * NO generateStaticParams, deliberately — this route renders on demand.
 *
 * Next classifies a dynamic route from what that function RETURNS: a non-empty
 * list builds `f` (dynamic), an EMPTY list builds a fully static route. A
 * static render then throws DYNAMIC_SERVER_USAGE, because the root layout
 * reads the session cookie for the header's account control and a static
 * render may not touch cookies — taking the whole route down with a 500 for
 * every slug, valid or not.
 *
 * Not hypothetical: that is exactly how /special-offers/[slug] broke on the
 * one site with no visible offers. It was reachable here too, because the
 * params lookup failed CLOSED to an empty list, so one API blip was enough to
 * change the build shape.
 *
 * Removing the function pins the route dynamic whatever the data does.
 * `force-dynamic` is deliberately NOT used: it would also downgrade fetchCache
 * to no-store and send every request to the API, where this leaves the
 * existing per-fetch cache and its tags exactly as they were.
 */

/**
 * The offer's own prose, as plain text — the field an editor actually writes.
 *
 * Measured on the live data before this existed: 18 of 29 offers carry no
 * `bonuses` value, and `bonuses` is a column on the GLOBAL `special_offers`
 * row — identical across every domain in the network, with only 8 distinct
 * values across 29 offers. Composed from it, every thin offer's meta
 * description came out as its title plus one sentence repeated on every sibling
 * page. `description` is the only one of the three that is unique per offer.
 */
function plainDescription(html: string | null | undefined): string {
  return (html ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Trimmed at a word boundary to the ~155 characters Google renders. */
function metaLength(text: string): string {
  return text.length <= 155 ? text : `${text.slice(0, 155).replace(/\s+\S*$/, '')}…`
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params
  try {
    const { data: offer } = await getSpecialOffer(slug)
    // This site's meta title / description, when the admin or the SEO seeder
    // set one (the API already resolves the site's own override over the
    // offer's default); otherwise the composed fallbacks below.
    const title = offer.meta_title?.trim() || offer.title
    /*
     * The written description first; the `bonuses` composition only as a
     * fallback for an offer nobody has written up yet — a content gap this file
     * cannot close, not something to paper over with longer boilerplate.
     */
    const prose = plainDescription(offer.description)
    const metaDescription = offer.meta_description?.trim() ?? ''
    const description = metaDescription !== ''
      ? metaLength(metaDescription)
      : prose !== ''
        ? metaLength(prose)
        : offer.bonuses
          ? `${offer.bonuses} — ${COPY.specialOffers.offerMetaSuffix}`
          : `${offer.title} — ${COPY.specialOffers.offerMetaSuffix}`
    return {
      title,
      description,
      alternates: { canonical: `/special-offers/${slug}` },
      openGraph: { type: 'article', url: `/special-offers/${slug}`, siteName: SITE_NAME, title, description, images: SHARE_IMAGES },
      // A hidden offer stays reachable by direct link so it can be reviewed,
      // but it must never enter the index. It is already absent from every
      // listing and from the sitemap; this stops a crawler that finds the URL
      // some other way (a shared link, a referrer) from indexing it.
      /*
       * TWO distinct gates.
       *
       * `!active` is the hard one: the offer is withdrawn, the page exists only
       * so an old link does not 404, and `follow: false` keeps it from passing
       * anything onward.
       *
       * `is_indexable` is the editorial one (SpecialOffer::isIndexable): true
       * unless an admin set noindex on this offer. Every other offer page is
       * indexed. `follow` stays true on a noindexed one: its casino and
       * category links are still worth following.
       *
       * The same flag filters the sitemap, so the two can never disagree.
       */
      ...(!offer.active
        ? { robots: { index: false, follow: false } }
        : offer.is_indexable === false
          ? { robots: { index: false, follow: true } }
          : {}),
    }
  } catch {
    return { title: COPY.errors.notFound }
  }
}

export default async function SpecialOfferDetailPage({ params }: Props) {
  const { slug } = await params

  let offer
  try {
    offer = (await getSpecialOffer(slug)).data
  } catch {
    notFound()
  }

  const banner = resolveImageUrl(offer.banner_image ?? offer.image_path)
  // EVERY bonus type carries a Claim. It used to be the Special Offers type
  // alone, which meant a Free Spins or Cashback bonus with a perfectly good
  // link rendered no way to take it. Where the button GOES is decided below:
  // the offer's own link when it has one, else the offer's page, where the
  // terms and the operator are.
  const claimable = true
  const pageUrl = `${SITE_URL}/special-offers/${slug}`
  const breadcrumb = buildBreadcrumbSchema(
    [
      { name: 'Home', url: SITE_URL },
      { name: 'Special Offers', url: `${SITE_URL}/special-offers` },
      { name: offer.title, url: pageUrl },
    ],
    pageUrl,
  )
  /*
   * `Offer`, and deliberately NOT `SpecialAnnouncement`.
   *
   * SpecialAnnouncement is scoped to public-health and emergency notices;
   * applying it to a casino bonus is schema misuse that risks a manual action
   * rather than a rich result. `Offer` is the type that describes a promotion.
   *
   * ONLY FIELDS WE ACTUALLY HOLD. No `price`, no `priceCurrency`, no
   * `availabilityEnds` — this API exposes none of them, and an Offer carrying an
   * invented figure is worse than no Offer at all. `bonuses` gets no property of
   * its own either: it reads like "100% up to €500", and the Offer properties
   * that take a figure expect a number or a PriceSpecification, not a sentence.
   */
  const offerProse = plainDescription(offer.description)
  const offerSchema = {
    '@context': 'https://schema.org',
    '@type': 'Offer',
    name: offer.title,
    url: pageUrl,
    ...(offerProse !== ''
      ? { description: offerProse }
      : offer.bonuses
        ? { description: offer.bonuses }
        : {}),
    ...(offer.casino?.name
      ? { offeredBy: { '@type': 'Organization', name: offer.casino.name } }
      : {}),
    ...(offer.bonus_category_name ? { category: offer.bonus_category_name } : {}),
  }

  const graph = [
    buildWebPageSchema({
      name: offer.title,
      url: pageUrl,
      // The prose, not the shared `bonuses` line that is identical network-wide.
      description: offerProse !== '' ? offerProse : (offer.bonuses ?? undefined),
      breadcrumbId: breadcrumbIdFor(pageUrl),
      dateModified: offer.updated_at,
    }),
    breadcrumb,
    offerSchema,
  ]

  // Only an offer that is not expired, of the claimable type and with its own
  // link gets the Claim button — the same rule as before, in one place.
  const showClaim = !offer.terms?.expired && claimable && !!offer.affiliate_url

  /**
   * The one line the offer bar carries: the bonus headline where there is one,
   * else the offer's own title. Never both — the bar is a single line on a
   * desktop, and a bar that wraps to three stops being a bar.
   */
  const barLine = offer.bonuses?.trim() || offer.title

  /**
   * A claim button says WHAT IT GIVES, and no more: "Claim 100 Free Spins"
   * (owner's call, 2026-12-19). It can only come from `bonuses`, which is a sentence an
   * editor wrote and not a field with a shape: its first clause, and only
   * while that is short enough to stay on one line inside a button. Anything
   * longer falls back to this site's own standing claim label.
   */
  /**
   * The strings an admin may have rewritten for this site, or for THIS casino
   * on this site.
   *
   * `page_copy` carries only the keys somebody actually overrode, already
   * resolved: the casino's wording over the site's, every token substituted,
   * and the third step already picked by whether this offer has a bonus code.
   * Every `??` below therefore falls back to the sentence this page has always
   * shipped — which is why an unreachable API, an API deployed before this
   * field existed, and "nobody has changed anything" all render identically.
   *
   * It is declared HERE, above the first `??` that reads it, because several
   * of them — the claim label, the line under the button — are computed long
   * before the claim block further down.
   */
  const copy = offer.page_copy

  const bonusHeadline = (offer.bonuses ?? '')
    .split(/[.·|]/)[0]
    // Everything from here on is a CONDITION, not the prize — "for
    // Registration", "on your first deposit" — and it is what pushed the
    // button onto two lines.
    .split(/\s+(?:for|on|upon|after|when|with)\s+/i)[0]
    .trim()
  const claimLabel = bonusHeadline !== '' && bonusHeadline.length <= 28
    ? `Claim ${bonusHeadline}`
    : COPY.specialOffers.claim

  /**
   * The line under the button. Only facts we hold: the mockup's "No deposit"
   * and "takes about 2 minutes" are claims about an operator's signup flow
   * this API cannot support — `min_deposit` null means NOT STATED, which is
   * not the same as none.
   */
  const microcopy = [
    offer.terms?.min_deposit?.trim() ? (copy?.microcopy_deposit ?? `Min deposit ${offer.terms.min_deposit.trim()}`) : null,
    copy?.microcopy_tail ?? 'T&Cs apply · 18+',
  ].filter((p): p is string => p !== null).join(' · ')

  /** The line above the title: who the offer is from, and what kind it is. */
  const kicker = [offer.casino?.name, offer.bonus_category_name].filter(Boolean).join(' · ')

  const bonusCode = offer.terms?.bonus_code?.trim() ?? ''

  /** "Claim it in 3 steps" — written from the operator's name and whether a
      bonus code exists; everything else is true of every offer here. */
  const defaultSteps: Array<{ title: string; body: string }> = [
    {
      title: `Open ${offer.casino?.name ?? 'the casino'}`,
      body: 'Use the button above, so the offer is tied to the account you create.',
    },
    {
      title: 'Register and verify your email',
      body: 'The casino confirms the address before it credits anything.',
    },
    bonusCode !== ''
      ? {
          title: `Enter the code ${bonusCode}`,
          body: 'Add it where the casino asks for a bonus code, before you finish the claim.',
        }
      : {
          title: 'Claim it in your account',
          body: 'The bonus appears in your account once the casino has approved the claim.',
        },
  ]

  const claimHeading = copy?.claim_heading ?? 'Claim it in 3 steps'
  const steps = [
    { title: copy?.step_one_title ?? defaultSteps[0].title, body: copy?.step_one_body ?? defaultSteps[0].body },
    { title: copy?.step_two_title ?? defaultSteps[1].title, body: copy?.step_two_body ?? defaultSteps[1].body },
    { title: copy?.step_three_title ?? defaultSteps[2].title, body: copy?.step_three_body ?? defaultSteps[2].body },
  ]

  /** Whether the coupon has anything to put in it — a heading over an empty
      card reads as terms withheld rather than terms never stated. */
  const hasTerms = !!offer.terms && (
    !!offer.terms.wagering_requirement?.trim() ||
    !!offer.terms.min_deposit?.trim() ||
    !!offer.terms.max_cashout?.trim() ||
    !!offer.terms.bonus_code?.trim() ||
    !!offer.terms.terms_url ||
    !!offer.terms.expires_at
  )

  // "More <type>": other offers of the same bonus type, from the same cached
  // endpoint /bonuses/<slug> renders. A failure only drops the section.
  const moreOffers = offer.bonus_category_slug
    ? ((await getBonusCategory(offer.bonus_category_slug))?.offers ?? []).filter((o) => o.id !== offer.id).slice(0, 3)
    : []

  return (
    <>
      {/* Records this visit, but only if the visitor accepted in the
          cookie banner. Renders nothing and never blocks the page. */}
      <OfferVisitTracker specialOfferId={offer.id} />

      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdScript(graph) }} />

      {/* ── THE OFFER BAR ──────────────────────────────────────────────────
          Full-bleed, so it sits outside the page measure, and sticky at 69px
          — this site's header height — rather than 0: the header is itself
          sticky at the top of the viewport, so a bar pinned to 0 would slide
          under it and vanish on the first scroll.

          It exists because the hero button scrolls away and this one does
          not. It renders only when there is something to claim. */}
      {showClaim && (
        <div className="sticky top-[69px] z-30 bg-brand text-brand-ink">
          <div className="mx-auto flex max-w-[94rem] items-center justify-between gap-3 px-4 py-2 sm:px-6 lg:px-8">
            <p className="line-clamp-2 text-sm font-bold leading-snug sm:truncate">{barLine}</p>
            <a
              href={offer.affiliate_url!}
              target="_blank"
              rel="nofollow sponsored noopener"
              className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-full bg-brand-ink px-5 text-sm font-bold text-brand-dark transition-opacity hover:opacity-90"
            >
              {copy?.sticky_cta ?? 'Claim now'}
            </a>
          </div>
        </div>
      )}

      {/* winpalack's detail-page measure — 90rem of content inside 16 / 24 / 32px
          gutters (94rem = 90rem + the 2rem desktop gutter on each side). */}
      <main className="mx-auto max-w-[94rem] px-4 sm:px-6 lg:px-8">
        <nav aria-label="Breadcrumb" className="flex flex-wrap gap-2 pt-[22px] text-[13px] text-faint">
          <Link href="/" className="-my-3 inline-block py-3 hover:text-brand">{copy?.breadcrumb_home ?? 'Home'}</Link>/<Link href="/special-offers" className="-my-3 inline-block py-3 hover:text-brand">{copy?.breadcrumb_offers ?? 'Special Offers'}</Link>/<b className="font-semibold text-ink">{offer.title}</b>
        </nav>

        {/* ── HERO ───────────────────────────────────────────────────────────
            TITLE, then the claim, then the artwork (owner's mockup,
            2026-12-18) — the reverse of the order this page carried since
            2026-12-16. A reader arriving from a listing has already seen the
            artwork and comes for the headline and a way to take it.

            The two buttons that used to share this row are now ONE: "Read the
            full review" is a link under the terms, where the mockup puts it,
            so there is no pair left to size. */}
        <section className="grid items-center gap-8 pt-7 lg:grid-cols-[1.05fr_0.95fr] lg:gap-12">
          <div className="min-w-0">
            {kicker && <p className="text-[13px] font-bold uppercase tracking-[0.08em] text-faint">{kicker}</p>}

            <h1 className="mt-2.5 font-display text-[30px] font-bold leading-[1.1] text-ink sm:text-[clamp(30px,3.4vw,42px)]">{offer.title}</h1>

            {offer.bonuses && (
              <p className="mt-3.5 font-display text-[22px] font-bold leading-[1.2] text-brand">{offer.bonuses}</p>
            )}

            {/* An EXPIRED offer keeps its page — the URL stays valid and the
                terms stay readable — but is never presented as claimable. */}
            {offer.terms?.expired ? (
              <p className="mt-6 rounded-xl border-2 border-brand bg-white px-4 py-3 text-sm text-muted">
                {copy?.expired_note ?? (
                  <>
                    This offer ended
                    {offer.terms.expires_at ? (
                      <> on <time dateTime={offer.terms.expires_at}>{offer.terms.expires_at}</time></>
                    ) : null}
                    . It is no longer available to claim.
                  </>
                )}{' '}
                <Link href="/special-offers" className="font-bold text-brand underline underline-offset-4">
                  {copy?.expired_link ?? 'See current offers'}
                </Link>
              </p>
            ) : showClaim ? (
              <>
                <a
                  href={offer.affiliate_url!}
                  target="_blank"
                  rel="nofollow sponsored noopener"
                  className="btn-blue mt-6 inline-flex min-h-[58px] w-full items-center justify-center px-8 text-[17px] font-bold sm:w-auto"
                >
                  {copy?.claim_cta ?? claimLabel} <span aria-hidden className="ml-2">→</span>
                </a>
                <p className="mt-3 text-[13px] text-muted">{microcopy}</p>
              </>
            ) : copy?.no_link_note ? (
              /* An offer with NO affiliate link renders nothing here by
                  default — the page simply has no button. The note appears only
                  once an editor writes one, so wiring this field cannot put a
                  sentence on a page that never had it. */
              <p className="mt-6 rounded-xl border-2 border-brand bg-white px-4 py-3 text-sm text-muted">{copy.no_link_note}</p>
            ) : null}

            <p className="mt-5 flex flex-wrap items-center gap-2 text-sm font-semibold text-muted">
              <Stars rating={offer.rating} />
              {offer.rating.toFixed(1)}
              {offer.casino && (
                <>
                  {` · ${copy?.hero_offer_by ?? 'Offer by'} `}
                  <Link href={`/casinos/${offer.casino.slug}`} className="text-brand hover:text-brand-dark">{offer.casino.name}</Link>
                </>
              )}
            </p>
          </div>

          {banner && (
            <div className="relative aspect-[16/7] overflow-hidden rounded-2xl">
              {/* `preload` + `fetchPriority`, not `priority`: in Next 16
                  `priority` emits the preload at the browser's default Low
                  priority, and this image is the mobile LCP. */}
              <Image src={banner} alt={offer.title} fill className="object-contain object-center" sizes={BANNER_SIZES} preload fetchPriority="high" />
            </div>
          )}
        </section>

        {/* ── CLAIM IT IN 3 STEPS ─────────────────────────────────────────── */}
        {showClaim && (
          <section className="mt-14" aria-labelledby="how-to-claim">
            <h2 id="how-to-claim" className="mb-5 font-display text-[24px] font-bold text-ink sm:text-[30px]">{claimHeading}</h2>
            <ol className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
              {steps.map((step, i) => (
                <li key={step.title} className="rounded-[20px] bg-soft p-5">
                  <span aria-hidden className="flex h-11 w-11 items-center justify-center rounded-full bg-brand font-display text-[20px] font-extrabold text-white">{i + 1}</span>
                  <h3 className="mt-4 font-display text-[19px] font-bold text-ink">{step.title}</h3>
                  <p className="mt-2 text-[15px] font-medium leading-[1.6] text-muted">{step.body}</p>
                </li>
              ))}
            </ol>
          </section>
        )}

        {/* ── KEY TERMS ────────────────────────────────────────────────────
            The coupon, unpinned from the side column. As an `lg:sticky`
            aside it rode beside the prose on a desktop and sat below three
            screens of it on a phone; the mockup gives it a heading and a
            place in the one column everybody reads. */}
        {hasTerms && offer.terms && (
          <section className="mt-12" aria-labelledby="key-terms">
            <h2 id="key-terms" className="mb-4 font-display text-[24px] font-bold text-ink sm:text-[30px]">{copy?.terms_heading ?? 'Key terms'}</h2>
            <div className="coupon rounded-[24px] border-2 border-brand bg-accent p-6 shadow-[0_6px_0_var(--color-brand-dark)]">
              <BonusTerms terms={offer.terms} copy={copy} />
              {offer.casino && (
                <div className="flex justify-between gap-3 border-b-2 border-dashed border-brand/30 py-2.5 font-semibold">
                  <span className="text-[#5a5130]">{copy?.terms_offer_by ?? 'Offer by'}</span>
                  <b>{offer.casino.name}</b>
                </div>
              )}
            </div>
          </section>
        )}

        {offer.description && (
          <section className="mt-12" aria-labelledby="about-offer">
            <h2 id="about-offer" className="mb-4 font-display text-[24px] font-bold text-ink sm:text-[30px]">{copy?.about_heading ?? 'About this offer'}</h2>
            <div className="prose max-w-[68ch] prose-p:text-[17px] prose-p:leading-[1.8] prose-p:text-muted prose-headings:text-ink prose-a:text-brand" dangerouslySetInnerHTML={{ __html: offer.description }} />
          </section>
        )}

        {/* The second button of the old pair, as the mockup has it: a link,
            under the terms it belongs with. */}
        {offer.casino && (
          <p className="mt-10">
            <Link
              href={`/casinos/${offer.casino.slug}`}
              className="-my-3 inline-flex min-h-11 items-center py-3 text-[17px] font-bold text-brand underline underline-offset-4 hover:text-brand-dark"
            >
              {copy?.review_link ?? `Read the full ${offer.casino.name} review`}
            </Link>
          </p>
        )}

        {moreOffers.length > 0 && offer.bonus_category_slug && (
          <section className="mt-14" aria-labelledby="more-offers">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <h2 id="more-offers" className="font-display text-[24px] font-bold text-ink sm:text-[30px]">{copy?.more_heading ?? `More ${offer.bonus_category_name ?? 'offers'}`}</h2>
              <Link href={`/bonuses/${offer.bonus_category_slug}`} className="inline-flex min-h-11 items-center font-bold text-brand hover:text-brand-dark">{copy?.more_show_all ?? 'View all →'}</Link>
            </div>
            <ul role="list" className="mt-5 flex flex-col gap-3">
              {moreOffers.map((o) => <OfferRow key={o.id} offer={o} cta={copy?.more_card_cta} />)}
            </ul>
          </section>
        )}

        {/* The 18+ line CLOSES the page, and names the commission — the
            mockup's own footnote, and the disclosure an affiliate page owes
            its reader whether or not a mockup asks for it. */}
        {/* The closing 18+ line, which an admin may replace outright.
            ONE key for the whole sentence, not a bold lead plus a body: the two
            halves are markup that differs per site, and an override of one half
            would render against a half it was never written for. */}
        <p className="mt-12 pb-4 text-xs leading-relaxed text-[#5a5130]">
          {copy?.footer_note ?? (
            <>
              <b>18+ only.</b> Gambling can be addictive — set limits and stop when it stops being fun. T&amp;Cs apply;
              read the full conditions on the operator&apos;s own site before depositing. We earn a commission if you sign
              up through our links.
            </>
          )}
        </p>
      </main>
    </>
  )
}
