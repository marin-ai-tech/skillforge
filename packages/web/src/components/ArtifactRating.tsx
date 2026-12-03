import type {
  ArtifactRating as ArtifactRatingData,
  ArtifactRatingComponent,
} from "../api/types.ts";
import { STR } from "../lib/strings.ts";

const PARTS = ["usage", "checks", "transfer", "likes", "quality"] as const;
type PartId = (typeof PARTS)[number];

const DEFAULT_WEIGHT: Record<PartId, number> = {
  usage: 0.3,
  checks: 0.2,
  transfer: 0.15,
  likes: 0.2,
  quality: 0.15,
};

function partView(rating: ArtifactRatingData | undefined, part: PartId): ArtifactRatingComponent {
  const c = rating?.components[part];
  return { value: c?.value ?? null, weight: c?.weight ?? DEFAULT_WEIGHT[part] };
}

function RatingPart({ part, component }: { part: PartId; component: ArtifactRatingComponent }) {
  return (
    <li data-part={part} className="space-y-0.5 text-sm text-ink">
      <div className="flex flex-wrap items-baseline gap-2">
        <span>{STR.art.rating.parts[part]}</span>
        {component.value == null ? (
          <>
            <span aria-hidden="true">{STR.art.rating.noValue}</span>
            <span className="sr-only">{STR.art.rating.noData}</span>
          </>
        ) : (
          <span>{STR.art.rating.percent(Math.round(component.value * 100))}</span>
        )}
        <span className="text-muted">
          {STR.art.rating.weight(Math.round(component.weight * 100))}
        </span>
      </div>
      <p className="text-xs text-ink">{STR.art.rating.partHelp[part]}</p>
    </li>
  );
}

function RatingHeadline({ rating }: { rating: ArtifactRatingData | undefined }) {
  if (rating?.enough && rating.score != null) {
    return <p className="text-sm font-medium text-ink">{STR.art.rating.score(rating.score)}</p>;
  }
  return (
    <div>
      <p className="text-sm font-medium text-ink">{STR.art.rating.notEnough}</p>
      <p className="text-xs text-ink">{STR.art.rating.needsPeople(rating?.people ?? 0)}</p>
    </div>
  );
}

export function ArtifactRating({ rating }: { rating: ArtifactRatingData | undefined }) {
  return (
    <section
      data-testid="artifact-rating"
      aria-labelledby="artifact-rating-heading"
      className="space-y-2 rounded-sf border border-line bg-surface-2 p-3"
    >
      <h2 id="artifact-rating-heading" className="text-sm font-medium text-ink">
        {STR.art.rating.title}
      </h2>
      <RatingHeadline rating={rating} />
      <ul className="space-y-1">
        {PARTS.map((part) => (
          <RatingPart key={part} part={part} component={partView(rating, part)} />
        ))}
      </ul>
      <p className="text-xs text-ink">{STR.art.rating.help}</p>
    </section>
  );
}
