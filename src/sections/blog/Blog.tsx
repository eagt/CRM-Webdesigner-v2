import Markdown, { defaultUrlTransform, type Components } from "react-markdown";
import { BODY_MEDIA_SCHEME, type BlogPost } from "@/spec";
import { findImage } from "../context";
import { Frame } from "../shared/Frame";
import { uiText } from "../shared/strings";
import { headingId, paragraphs } from "../shared/text";
import { Visual } from "../shared/Visual";
import type {
  BlogContext,
  BlogPagination,
  SectionContext,
  SectionProps,
  VariantMap,
} from "../types";

/**
 * The blog (P8.4a). `blogPost` is the post list: the published posts of
 * `context.blog`, newest first, each an `article` with its title (an `h3`
 * linking to the post's page), date, author, category, tags, excerpt and
 * cover. `BlogPostView` is a post's own page: the title is the page's `h1`,
 * then the same details, the cover with its alt text and the Markdown body.
 */

/** The date as the site's language writes it, e.g. "1 June 2026". UTC: a date has no time zone. */
function longDate(date: string, language: string): string {
  return new Intl.DateTimeFormat(language, {
    dateStyle: "long",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
}

/**
 * The category: a link to its page when it has one (P8.8), marked as the
 * current page on that page; plain text otherwise (a draft's category in the
 * editor's preview).
 */
function Category({ name, blog }: { name: string; blog: BlogContext }) {
  const page = blog.categories.find((category) => category.name === name);
  if (!page) return <>{name}</>;
  return (
    <a
      className="section-link blog__category"
      href={page.href}
      aria-current={blog.category === name ? "page" : undefined}
    >
      {name}
    </a>
  );
}

/** Date, author and category on one line, with a dot between them. */
function PostMeta({ post, blog }: { post: BlogPost; blog: BlogContext }) {
  const parts = [
    <time key="date" dateTime={post.date}>
      {longDate(post.date, blog.language)}
    </time>,
    <span key="author">{uiText.byAuthor(post.author)}</span>,
    ...(post.category
      ? [
          <span key="category">
            {uiText.inCategory} <Category name={post.category} blog={blog} />
          </span>,
        ]
      : []),
  ];
  return (
    <p className="blog__meta section-text--muted">
      {parts.flatMap((part, i) =>
        i === 0
          ? [part]
          : [
              <span key={`dot-${i}`} aria-hidden="true">
                {" · "}
              </span>,
              part,
            ],
      )}
    </p>
  );
}

function PostTags({ tags }: { tags: readonly string[] }) {
  if (tags.length === 0) return null;
  return (
    <ul className="blog__tags" role="list" aria-label={uiText.tags}>
      {tags.map((tag) => (
        <li key={tag} className="blog__tag section-text--muted">
          {tag}
        </li>
      ))}
    </ul>
  );
}

/**
 * The menu of the list's pages (P8.4b): newer, every page by number (the one
 * shown marked `aria-current`), older. A `nav` named after the list, so two
 * lists with different headings have different names. No script: each page
 * is a page of its own.
 */
function Pagination({
  pagination,
  heading,
}: {
  pagination: BlogPagination;
  heading: string | undefined;
}) {
  const { current, pages } = pagination;
  const at = (n: number) => pages.find((p) => p.number === n);
  const newer = at(current - 1);
  const older = at(current + 1);
  return (
    <nav className="blog__pages" aria-label={uiText.blogPages(heading)}>
      <ul className="blog__pages-list" role="list">
        {newer ? (
          <li>
            <a
              className="section-link blog__page-link"
              href={newer.href}
              rel="prev"
            >
              {uiText.newerPosts}
            </a>
          </li>
        ) : null}
        {pages.map((page) => (
          <li key={page.number}>
            <a
              className={
                page.number === current
                  ? "section-link blog__page-link blog__page-link--current"
                  : "section-link blog__page-link"
              }
              href={page.href}
              aria-label={uiText.pageNumber(page.number)}
              aria-current={page.number === current ? "page" : undefined}
            >
              {page.number}
            </a>
          </li>
        ))}
        {older ? (
          <li>
            <a
              className="section-link blog__page-link"
              href={older.href}
              rel="next"
            >
              {uiText.olderPosts}
            </a>
          </li>
        ) : null}
      </ul>
    </nav>
  );
}

function BlogList({ section, context }: SectionProps<"blogPost">) {
  const { posts, pagination, category, href } = context.blog;
  // A category's page (P8.8) is headed by the category; the list's own
  // heading and introduction speak for the whole blog, so they are left out.
  const heading = category
    ? uiText.categoryHeading(category)
    : section.content.heading;
  const intro = category ? undefined : section.content.intro;
  return (
    <Frame
      section={section}
      className="blog blog--default"
      label={heading ? undefined : uiText.blog}
    >
      <div className="section-container blog__inner">
        {heading || intro ? (
          <div className="section-stack">
            {heading ? (
              <h2 id={headingId(section.id)} className="section-heading">
                {heading}
              </h2>
            ) : null}
            {intro
              ? paragraphs(intro).map((text, i) => (
                  <p key={i} className="section-text section-text--lead">
                    {text}
                  </p>
                ))
              : null}
          </div>
        ) : null}
        {posts.length === 0 ? (
          <p className="section-text section-text--muted">{uiText.noPosts}</p>
        ) : (
          <ul className="blog__posts" role="list">
            {posts.map(({ post, href }) => {
              const cover = findImage(context, post.cover);
              return (
                <li key={post.id} className="blog__item">
                  <article
                    className={
                      cover ? "blog__post blog__post--cover" : "blog__post"
                    }
                  >
                    {cover ? (
                      // The title beside it names the post: decoration here.
                      <Visual
                        item={cover}
                        context={context}
                        decorative
                        className="blog__cover"
                      />
                    ) : null}
                    <div className="blog__text">
                      <h3 className="blog__title">
                        <a className="section-link blog__link" href={href}>
                          {post.title}
                        </a>
                      </h3>
                      <PostMeta post={post} blog={context.blog} />
                      {post.excerpt ? (
                        <p className="section-text blog__excerpt">
                          {post.excerpt}
                        </p>
                      ) : null}
                      <PostTags tags={post.tags} />
                    </div>
                  </article>
                </li>
              );
            })}
          </ul>
        )}
        {pagination ? (
          <Pagination pagination={pagination} heading={heading} />
        ) : null}
        {category && href !== null ? (
          <p className="blog__back">
            <a className="section-link" href={href}>
              {uiText.allPosts}
            </a>
          </p>
        ) : null}
      </div>
    </Frame>
  );
}

export const blogVariants: VariantMap<"blogPost"> = {
  default: BlogList,
};

/**
 * The Markdown of a body, CommonMark only. Raw HTML is dropped (`skipHtml`),
 * so a body can never add markup or script; link addresses go through
 * react-markdown's own filter (no `javascript:`). A picture is drawn only
 * when its address is `media:<id>` of an image of the media library (P8.5b),
 * with the library's alt text and size, so the export carries it; any other
 * picture is dropped. The title is the page's `h1`, so a `#` heading is
 * drawn as an `h2`.
 */
function markdownParts(context: SectionContext): Components {
  return {
    h1: ({ children }) => <h2>{children}</h2>,
    img: ({ src }) => {
      const id =
        typeof src === "string" && src.startsWith(BODY_MEDIA_SCHEME)
          ? src.slice(BODY_MEDIA_SCHEME.length)
          : undefined;
      const item = findImage(context, id);
      return item ? (
        <Visual item={item} context={context} className="blog-post__picture" />
      ) : null;
    },
  };
}

/** Keeps a picture's `media:` address for `markdownParts`; every other address as react-markdown filters it. */
const urlTransform = (url: string, key: string) =>
  key === "src" && url.startsWith(BODY_MEDIA_SCHEME)
    ? url
    : defaultUrlTransform(url);

export function BlogPostView({
  post,
  context,
}: {
  post: BlogPost;
  context: SectionContext;
}) {
  const cover = findImage(context, post.cover);
  const { href } = context.blog;
  return (
    <article className="blog-post section-base section-block">
      <div className="section-container blog-post__inner">
        <div className="section-stack blog-post__header">
          <h1 className="section-heading blog-post__title">{post.title}</h1>
          <PostMeta post={post} blog={context.blog} />
          <PostTags tags={post.tags} />
        </div>
        {cover ? (
          <Visual
            item={cover}
            context={context}
            priority
            className="blog-post__cover"
          />
        ) : null}
        <div className="blog-post__body">
          <Markdown
            skipHtml
            urlTransform={urlTransform}
            components={markdownParts(context)}
          >
            {post.body}
          </Markdown>
        </div>
        {href !== null ? (
          <p className="blog-post__back">
            <a className="section-link" href={href}>
              {uiText.allPosts}
            </a>
          </p>
        ) : null}
      </div>
    </article>
  );
}
