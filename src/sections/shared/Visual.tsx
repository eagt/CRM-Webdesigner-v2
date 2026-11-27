import {
  imageSrcSet,
  type ImageMedia,
  type MediaItem,
  type VideoMedia,
} from "@/spec";
import { findImage } from "../context";
import type { SectionContext } from "../types";
import { uiText } from "./strings";

interface VisualProps {
  item: MediaItem;
  context: SectionContext;
  /** Purely decorative image: empty alt text, so a screen reader skips it. */
  decorative?: boolean;
  /** Above the fold (hero): load now instead of lazily. */
  priority?: boolean;
  /** Extra block class from the section, e.g. `about__visual`. */
  className?: string;
}

/**
 * An image or a video of the media library.
 *
 * - Images: plain `<img>` with the spec's alt text and size (no layout jump).
 *   Not `next/image`: the exported site has no image server.
 * - Videos never autoplay, so WCAG 2.2.2 (pause, stop, hide) is met by the
 *   browser's own controls. Uploaded and linked files get `controls`, the
 *   poster and caption tracks. YouTube and Vimeo are an iframe whose address
 *   is built here from a fixed template and the stored id, never from a raw
 *   URL.
 */
export function Visual({
  item,
  context,
  decorative = false,
  priority = false,
  className,
}: VisualProps) {
  const cls = className ? `section-visual ${className}` : "section-visual";
  return item.kind === "image" ? (
    <Picture
      item={item}
      decorative={decorative}
      priority={priority}
      className={cls}
    />
  ) : (
    <Video item={item} context={context} className={cls} />
  );
}

/** The layout is at most about 1200px wide and full width below that. */
const IMAGE_SIZES = "(min-width: 1200px) 1200px, 100vw";

function Picture({
  item,
  decorative,
  priority,
  className,
}: {
  item: ImageMedia;
  decorative: boolean;
  priority: boolean;
  className: string;
}) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- the export has no image optimiser; a plain <img> renders the same everywhere
    <img
      className={`${className} section-visual--image`}
      src={item.url}
      srcSet={imageSrcSet(item)}
      sizes={item.variants?.length ? IMAGE_SIZES : undefined}
      alt={decorative ? "" : item.alt}
      width={item.width}
      height={item.height}
      loading={priority ? "eager" : "lazy"}
      decoding="async"
    />
  );
}

/** Embed address for a hosted video: fixed template + validated id. */
export function embedUrl(source: VideoMedia["source"]): string | undefined {
  if (source.type === "youtube")
    return `https://www.youtube-nocookie.com/embed/${source.videoId}`;
  if (source.type === "vimeo")
    return `https://player.vimeo.com/video/${source.videoId}`;
  return undefined;
}

function Video({
  item,
  context,
  className,
}: {
  item: VideoMedia;
  context: SectionContext;
  className: string;
}) {
  const { source } = item;
  if (source.type === "youtube" || source.type === "vimeo") {
    return (
      <div className={`${className} section-visual--embed`}>
        <iframe
          className="section-visual__frame"
          src={embedUrl(source)}
          title={item.title}
          loading="lazy"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
          sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
        />
      </div>
    );
  }
  const poster = findImage(context, item.poster);
  return (
    <video
      className={`${className} section-visual--video`}
      controls
      playsInline
      preload="metadata"
      poster={poster?.url}
      aria-label={item.title}
    >
      <source src={source.url} type={source.mimeType} />
      {item.captions?.map((track, i) => (
        <track
          key={track.language}
          kind="captions"
          src={track.url}
          srcLang={track.language}
          label={track.language}
          default={i === 0}
        />
      ))}
      {uiText.videoFallback}
    </video>
  );
}
