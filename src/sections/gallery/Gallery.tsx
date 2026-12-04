import type { MediaItem } from "@/spec";
import { findMedia } from "../context";
import { Frame } from "../shared/Frame";
import { uiText } from "../shared/strings";
import { headingId } from "../shared/text";
import { Visual } from "../shared/Visual";
import type { SectionProps, VariantMap } from "../types";

type Props = SectionProps<"gallery">;

/**
 * The items of the gallery the section points at: each a `figure` with the
 * image (its alt text) or the video (controls, never autoplay), and its
 * caption in a `figcaption` when it has one (P8.2). An item whose media is
 * missing from the library is left out.
 */
function GalleryView({ section, context }: Props, layout: "grid" | "masonry") {
  const heading = section.content.heading;
  const gallery = context.galleries.find(
    (g) => g.id === section.content.galleryId,
  );
  const items = (gallery?.items ?? []).flatMap((item) => {
    const media = findMedia(context, item.mediaId);
    return media ? [{ media, caption: item.caption }] : [];
  }) satisfies { media: MediaItem; caption?: string }[];
  return (
    <Frame
      section={section}
      className={`gallery gallery--${layout}`}
      label={heading ? undefined : uiText.gallery}
    >
      <div className="section-container gallery__inner">
        {heading ? (
          <h2 id={headingId(section.id)} className="section-heading">
            {heading}
          </h2>
        ) : null}
        {items.length > 0 ? (
          <ul className="gallery__items" role="list">
            {items.map(({ media, caption }, i) => (
              <li key={i} className="gallery__item">
                <figure className="gallery__figure">
                  <Visual
                    item={media}
                    context={context}
                    className="gallery__media"
                  />
                  {caption ? (
                    <figcaption className="gallery__caption section-text--muted">
                      {caption}
                    </figcaption>
                  ) : null}
                </figure>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </Frame>
  );
}

/** Grid: images cropped to one shape, in even rows. */
const GalleryGrid = (props: Props) => GalleryView(props, "grid");
/** Masonry: images at their own shape, in columns. */
const GalleryMasonry = (props: Props) => GalleryView(props, "masonry");

export const galleryVariants: VariantMap<"gallery"> = {
  grid: GalleryGrid,
  masonry: GalleryMasonry,
};
