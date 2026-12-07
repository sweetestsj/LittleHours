"use client";

import { useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  Clock,
  ExternalLink,
  Globe,
  Home,
  MapPin,
  Search,
  Sparkles,
  Zap,
} from "lucide-react";
import type { EnergyLevel } from "@/db/schema";
import { getDictionary } from "@/lib/i18n";
import type {
  Locale,
  RecommendationItem,
  RecommendationLink,
} from "@/lib/types";

export interface ActivityCardProps {
  locale?: Locale;
  item: RecommendationItem;
  childAgeMonths: number;
  onSelectForFeedback: (item: RecommendationItem) => void;
}

const ENERGY_BADGE_CLASSES: Record<EnergyLevel, string> = {
  calm: "bg-sage/12 text-sage border-sage/20",
  moderate: "bg-amber/12 text-amber-deep border-amber/25",
  active: "bg-terracotta/12 text-terracotta-deep border-terracotta/20",
};

function formatTagLabel(tag: string): string {
  return tag.replace(/-/g, " ");
}

export function ActivityCard({
  locale = "en",
  item,
  childAgeMonths,
  onSelectForFeedback,
}: ActivityCardProps) {
  const [expanded, setExpanded] = useState(false);
  const dict = getDictionary(locale);
  const t = dict.card;

  const isPlace = item.sourceType === "place";
  const isCustom = item.sourceType === "custom";
  const links = item.links ?? [];
  const energyLabel =
    item.energyLevel === "calm"
      ? t.energyCalm
      : item.energyLevel === "active"
        ? t.energyActive
        : t.energyModerate;
  const energyBadgeClass = ENERGY_BADGE_CLASSES[item.energyLevel];
  const prepLabel =
    item.prepMinutes === 0 ? t.zeroPrep : t.prepMin(item.prepMinutes);

  const hasDetails =
    item.materials.length > 0 ||
    Boolean(item.address) ||
    item.tags.length > 0;

  const openStatusBadge = (() => {
    if (!isPlace) return null;
    if (item.isOpenNow === true) {
      return {
        label: t.openNow,
        className: "border-sage/25 bg-sage/12 text-sage",
      };
    }
    if (item.isOpenNow === false) {
      return {
        label: t.closed,
        className: "border-rate-1/25 bg-rate-1/10 text-rate-1",
      };
    }
    if (item.openStatusLabel || item.isOpenNow === null) {
      return {
        label: t.hoursUnknown,
        className: "border-warm-border bg-linen text-muted",
      };
    }
    return null;
  })();

  return (
    <article className="rounded-3xl border border-warm-border bg-card p-4 shadow-[0_2px_10px_rgba(42,33,27,0.05)]">
      {/* Top badges row */}
      <div className="flex flex-wrap items-center gap-1.5">
        {isPlace ? (
          <>
            <span className="inline-flex items-center gap-1 rounded-full border border-terracotta/25 bg-terracotta/10 px-2.5 py-1 text-[11px] font-semibold text-terracotta-deep">
              <MapPin className="h-3 w-3 shrink-0" aria-hidden />
              {t.nearbyOuting}
            </span>
            {item.distanceLabel && (
              <span className="inline-flex items-center rounded-full border border-warm-border bg-sand/80 px-2.5 py-1 text-[11px] font-medium text-ink/85">
                {item.distanceLabel}
              </span>
            )}
            {openStatusBadge && (
              <span
                className={`inline-flex items-center rounded-full border px-2.5 py-1 text-[11px] font-semibold ${openStatusBadge.className}`}
              >
                {openStatusBadge.label}
              </span>
            )}
          </>
        ) : (
          <>
            {isCustom ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-amber/30 bg-amber/12 px-2.5 py-1 text-[11px] font-semibold text-amber-deep">
                <Sparkles className="h-3 w-3 shrink-0" aria-hidden />
                {t.aiIdea}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full border border-warm-border bg-sand px-2.5 py-1 text-[11px] font-semibold text-ink/85">
                <Home className="h-3 w-3 shrink-0 text-muted" aria-hidden />
                {t.atHome}
              </span>
            )}
            <span className="inline-flex items-center gap-1 rounded-full border border-warm-border bg-linen px-2.5 py-1 text-[11px] font-medium text-muted">
              <Clock className="h-3 w-3 shrink-0" aria-hidden />
              {prepLabel}
            </span>
            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${energyBadgeClass}`}
            >
              <Zap className="h-3 w-3 shrink-0" aria-hidden />
              {energyLabel}
            </span>
          </>
        )}
      </div>

      {/* Title & description */}
      <h3 className="mt-3 font-display text-lg font-semibold leading-snug text-ink">
        {item.title}
      </h3>
      <p className="mt-1.5 text-sm leading-relaxed text-muted">
        {item.description}
      </p>

      {/* Highlighted "Why it fits" callout box */}
      <div className="mt-3 rounded-2xl border border-warm-border/70 bg-linen px-3 py-2.5 text-xs leading-relaxed text-ink/90">
        <div className="mb-0.5 flex items-center gap-1.5 font-semibold text-terracotta-deep">
          <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden />
          <span>{t.whyItFits(childAgeMonths)}</span>
        </div>
        <p>{item.whyItFits}</p>
      </div>

      {/* External links row */}
      {links.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {links.map((link: RecommendationLink) => {
            const pillConfig =
              link.kind === "maps"
                ? {
                    label: t.linkMaps,
                    Icon: MapPin,
                    className:
                      "border-terracotta/25 bg-terracotta/10 text-terracotta-deep hover:border-terracotta/45 hover:bg-terracotta/15",
                  }
                : link.kind === "website"
                  ? {
                      label: t.linkWebsite,
                      Icon: Globe,
                      className:
                        "border-sage/30 bg-sage/12 text-sage hover:border-sage/50 hover:bg-sage/20",
                    }
                  : {
                      label: t.linkSearch,
                      Icon: Search,
                      className:
                        "border-warm-border bg-sand/85 text-ink/85 hover:bg-sand hover:text-ink",
                    };

            const { label, Icon, className } = pillConfig;

            return (
              <a
                key={`${link.kind}-${link.url}`}
                href={link.url}
                target="_blank"
                rel="noopener noreferrer"
                className={`inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition active:scale-[0.98] ${className}`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
                <span>{label}</span>
                <ExternalLink
                  className="h-3 w-3 shrink-0 opacity-70"
                  aria-hidden
                />
              </a>
            );
          })}
        </div>
      )}

      {/* Expandable details section */}
      {hasDetails && (
        <div className="mt-2.5">
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            aria-expanded={expanded}
            className="flex min-h-11 w-full items-center justify-between rounded-2xl px-2 text-xs font-semibold text-muted transition hover:bg-linen hover:text-ink"
          >
            <span>
              {isPlace ? t.detailsOutingToggle : t.detailsToggle}
            </span>
            <ChevronDown
              className={`h-4 w-4 shrink-0 transition-transform duration-200 ${
                expanded ? "rotate-180" : ""
              }`}
              aria-hidden
            />
          </button>

          {expanded && (
            <div className="mt-1.5 space-y-2.5 rounded-2xl border border-warm-border/70 bg-linen/60 p-3 text-xs">
              {item.address && (
                <div className="flex items-start gap-2 text-ink/90">
                  <MapPin
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 text-terracotta"
                    aria-hidden
                  />
                  <span>{item.address}</span>
                </div>
              )}

              {item.materials.length > 0 && (
                <div>
                  <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">
                    {t.detailsToggle}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {item.materials.map((material) => (
                      <span
                        key={material}
                        className="rounded-full border border-warm-border bg-card px-2.5 py-1 text-xs font-medium text-ink"
                      >
                        {material}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {item.tags.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {item.tags.map((tag) => (
                    <span
                      key={tag}
                      className="rounded-full border border-warm-border/80 bg-sand/70 px-2.5 py-0.5 text-[11px] font-medium text-muted"
                    >
                      {formatTagLabel(tag)}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Primary thumb-friendly CTA */}
      <div className="mt-3.5">
        <button
          type="button"
          onClick={() => onSelectForFeedback(item)}
          className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-2xl border border-terracotta/25 bg-terracotta/10 px-4 py-2.5 text-sm font-semibold text-terracotta-deep transition hover:border-terracotta hover:bg-terracotta hover:text-white active:scale-[0.99]"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden />
          <span>{t.rateCta}</span>
        </button>
      </div>
    </article>
  );
}
