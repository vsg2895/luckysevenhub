import Link from 'next/link'
import { Stars } from '@/components/CasinoCard'
import type { SpecialOffer } from '@shared/types/specialOffer'

/**
 * One offer on the listing pages, in the card vocabulary of
 * sites/luckysevenhub-redesign.html: whose it is, its name, the bonus in
 * cobalt, the stars, then the actions. No artwork — the design's offer
 * cells are text, and the offer page shows the banner whole.
 */
export default function SpecialOfferCard({ offer }: { offer: SpecialOffer }) {
  // EVERY bonus type carries a Claim. It used to be the Special Offers type
  // alone, which meant a Free Spins or Cashback bonus with a perfectly good
  // link rendered no way to take it. Where the button GOES is decided below:
  // the offer's own link when it has one, else the offer's page, where the
  // terms and the operator are.
  const claimable = true

  return (
    <article className="card-pop flex flex-col gap-1.5 rounded-[22px] border-2 border-line bg-white p-5">
      {/* WHOSE bonus this is, above its name: a card in a grid of twenty does
          not say who gives it, which is the first thing someone comparing
          offers needs. Omitted, not blank, when the casino is not loaded. */}
      {offer.casino?.name && (
        <p className="text-[13px] font-semibold text-faint">{offer.casino.name}</p>
      )}
      <h3 className="text-base font-bold leading-snug text-ink">
        <Link href={`/special-offers/${offer.slug}`} className="block py-0.5 hover:text-brand">{offer.title}</Link>
      </h3>
      {offer.bonuses && <p className="font-display text-base font-bold text-brand">{offer.bonuses}</p>}
      <Stars rating={offer.rating} className="text-sm" />
      <div className="mt-auto flex gap-2 pt-3">
        {/*
          * Claim is on EVERY bonus type now. Where it goes depends on the offer:
          *
          * Three states, and the middle one is why this is not just
          * `offer.affiliate_url &&`:
          *
          *   has a link →  Details · Claim → the operator
          *   no link    →  Claim alone, leading to the offer's own
          *                              page, where the terms and the operator
          *                              are. One button rather than two to the
          *                              same place.
          */}
        {!(claimable && !offer.affiliate_url) && (
          <Link href={`/special-offers/${offer.slug}`} className="btn-white flex min-h-11 flex-1 items-center justify-center px-3 text-center text-sm font-bold">Details</Link>
        )}
        {claimable && (
          offer.affiliate_url ? (
            <a href={offer.affiliate_url} target="_blank" rel="nofollow sponsored noopener" data-offer-id={offer.id} className="btn-blue flex min-h-11 flex-1 items-center justify-center px-3 text-center text-sm font-bold">Claim</a>
          ) : (
            // No affiliate URL of its own: the offer's page is the only place that
            // can actually lead to the operator, so Claim goes there rather than
            // nowhere. An internal link, so no sponsored rel.
            <Link href={`/special-offers/${offer.slug}`} className="btn-blue flex min-h-11 flex-1 items-center justify-center px-3 text-center text-sm font-bold">Claim</Link>
          )
        )}
      </div>
    </article>
  )
}
