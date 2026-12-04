import type { ImageMedia } from "@/spec";
import { findImage } from "../context";
import { Frame } from "../shared/Frame";
import { uiText } from "../shared/strings";
import { headingId } from "../shared/text";
import { Visual } from "../shared/Visual";
import type { SectionProps, VariantMap } from "../types";

type Props = SectionProps<"gallery">;

/**
 * The images of the gallery the section points at, with their alt text.
 * Captions, videos in a gallery and the gallery's own columns arrive with
 * P8.2; until then a video item or an unknown media id is left out.
 */
function GalleryView({ section, context }: Props, layout: "grid" | "masonry") {
  const heading = section.content.heading;
  const gallery = context.galleries.find(
    (g) => g.id === section.content.galleryId,
  );
  const images = (gallery?.items ?? [])
    .map((item) => findImage(context, item.mediaId))
    .filter((image): image is ImageMedia => image !== undefined);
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
        {images.length > 0 ? (
          <ul className="gallery__items" role="list">
            {images.map((image, i) => (
              <li key={i} className="gallery__item">
                <Visual
                  item={image}
                  context={context}
                  className="gallery__image"
                />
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
