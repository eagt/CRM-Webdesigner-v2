"use client";

import { useEffect, useId, useRef, useState, type Ref } from "react";
import {
  BODY_MEDIA_SCHEME,
  blogPage,
  postPageSlug,
  type BlogPost,
  type SiteSpec,
} from "@/spec";
import {
  addCategory,
  addPost,
  joinTags,
  parseTags,
  postsNewestFirst,
  removeCategory,
  removePost,
  setPostsPerPage,
  updatePost,
  type PostField,
  type PostPatch,
} from "./blog-transforms";
import { CommitField } from "./CommitField";
import { FoldPanel } from "./FoldPanel";
import { MediaField } from "./MediaField";
import { itemName, type MediaEnv } from "./media-types";
import { UI } from "./strings";
import styles from "./editor.module.css";

const T = UI.blog;

export interface BlogPanelProps {
  spec: SiteSpec;
  /** May this person remove posts (the `delete` right)? */
  canRemove: boolean;
  media: MediaEnv;
  onSpec: (spec: SiteSpec, key?: string) => void;
  announce: (message: string) => void;
  /** The open post (P8.5b: the shell shows its page in the preview), or `null`. */
  openId: string | null;
  onOpen: (postId: string | null) => void;
}

/** Today in the person's own time zone, `YYYY-MM-DD`: the date of a new post. */
const today = () => {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
};

/**
 * The blog's posts (P8.5a), shown when the post list is the selected section:
 * every post, newest first, drafts too; New Post (a draft); the open post's
 * fields; and the blog's settings. Posts are site-wide content, so the shell
 * opens this panel only with site-wide rights, and Remove Post needs
 * `delete`. Fields edit the draft as you type (`CommitField`); a value the
 * schema refuses stays in its field with the problem beside it.
 */
export function BlogPanel({
  spec,
  canRemove,
  media,
  onSpec,
  announce,
  openId,
  onOpen: setOpenId,
}: BlogPanelProps) {
  const headingId = useId();
  const titleRef = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const newRef = useRef<HTMLButtonElement>(null);
  const focus = useRef<"title" | "new" | null>(null);
  useEffect(() => {
    if (focus.current === "title") titleRef.current?.focus();
    if (focus.current === "new") newRef.current?.focus();
    focus.current = null;
  });

  const posts = postsNewestFirst(spec.blog);
  const open = spec.blog.posts.find((p) => p.id === openId) ?? null;

  const add = () => {
    const result = addPost(spec, { date: today() });
    if (!result.ok) return;
    onSpec(result.spec);
    setOpenId(result.postId);
    focus.current = "title";
    announce(T.added);
  };

  return (
    <FoldPanel headingId={headingId} heading={T.heading}>
      <p className={styles.help}>{T.help}</p>
      {posts.length === 0 ? (
        <p className={styles.empty}>{T.empty}</p>
      ) : (
        <ol className={styles.list} aria-label={T.listLabel}>
          {posts.map((post) => (
            <li key={post.id}>
              <button
                type="button"
                className={styles.item}
                aria-current={post.id === openId ? "true" : undefined}
                onClick={() => setOpenId(post.id)}
              >
                <span className={styles.itemTitle}>{post.title}</span>
                <span className={styles.itemMeta}>
                  {T.rowDetails(T.statusWord[post.status], post.date)}
                </span>
              </button>
            </li>
          ))}
        </ol>
      )}
      <button type="button" ref={newRef} className={styles.add} onClick={add}>
        {T.newPost}
      </button>

      {open ? (
        <PostForm
          key={open.id}
          spec={spec}
          post={open}
          canRemove={canRemove}
          media={media}
          onSpec={onSpec}
          announce={announce}
          titleRef={titleRef}
          errorPrefix={headingId}
          onRemoved={() => {
            setOpenId(null);
            focus.current = "new";
          }}
          onClose={() => {
            setOpenId(null);
            focus.current = "new";
            announce(T.closed);
          }}
        />
      ) : null}

      <BlogSettings spec={spec} onSpec={onSpec} announce={announce} />
    </FoldPanel>
  );
}

function PostForm({
  spec,
  post,
  canRemove,
  media,
  onSpec,
  announce,
  titleRef,
  errorPrefix,
  onRemoved,
  onClose,
}: {
  spec: SiteSpec;
  post: BlogPost;
  canRemove: boolean;
  media: MediaEnv;
  onSpec: (spec: SiteSpec, key?: string) => void;
  announce: (message: string) => void;
  titleRef: Ref<HTMLInputElement & HTMLTextAreaElement>;
  errorPrefix: string;
  onRemoved: () => void;
  onClose: () => void;
}) {
  const categoryId = useId();
  const pictureSaid = useRef<string | null>(null);
  const statusId = useId();
  const id = post.id;

  /** One field's edit: `null` when the draft took it, else the problem in words. */
  const commit = (field: PostField, patch: PostPatch): string | null => {
    const result = updatePost(spec, id, patch);
    if (result.ok) {
      onSpec(result.spec, `post:${id}:${field}`);
      return null;
    }
    if (result.reason !== "invalid") return null;
    return (
      result.problems[field] ??
      Object.values(result.problems)[0] ??
      UI.form.required
    );
  };
  const done = (label: string) => () => announce(T.changed(label));

  const blog = blogPage(spec);
  const path = blog ? `/${postPageSlug(blog.slug, post.slug)}` : null;
  const slugHelp =
    path === null
      ? T.slugHelpNoList
      : post.status === "published"
        ? T.slugHelp(path)
        : T.slugHelpDraft(path);
  const categories = spec.blog.settings.categories;

  return (
    <fieldset className={styles.group}>
      <legend className={styles.legend}>{T.postGroup(post.title)}</legend>
      <p className={styles.help}>{T.inPreview}</p>
      <CommitField
        label={T.title}
        value={post.title}
        inputRef={titleRef}
        onCommit={(text) => commit("title", { title: text })}
        onDone={done(T.title)}
      />
      <CommitField
        label={T.slug}
        value={post.slug}
        help={slugHelp}
        onCommit={(text) => commit("slug", { slug: text.trim() })}
        onDone={done(T.slug)}
      />
      <CommitField
        label={T.date}
        type="date"
        value={post.date}
        onCommit={(text) => commit("date", { date: text })}
        onDone={done(T.date)}
      />
      <CommitField
        label={T.author}
        value={post.author}
        onCommit={(text) => commit("author", { author: text })}
        onDone={done(T.author)}
      />
      <div className={styles.field}>
        <label htmlFor={categoryId} className={styles.label}>
          {T.category}
        </label>
        <select
          id={categoryId}
          className={styles.select}
          value={post.category ?? ""}
          aria-describedby={
            categories.length === 0 ? `${categoryId}-help` : undefined
          }
          onChange={(event) => {
            const value = event.target.value;
            const problem = commit("category", {
              category: value === "" ? null : value,
            });
            announce(problem ?? T.changed(T.category));
          }}
        >
          <option value="">{T.noCategory}</option>
          {categories.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
        {categories.length === 0 ? (
          <p id={`${categoryId}-help`} className={styles.help}>
            {T.noCategories}
          </p>
        ) : null}
      </div>
      <CommitField
        label={T.tags}
        value={joinTags(post.tags)}
        help={T.tagsHelp}
        same={(text, value) => joinTags(parseTags(text)) === value}
        onCommit={(text) => commit("tags", { tags: parseTags(text) })}
        onDone={done(T.tags)}
      />
      <CommitField
        label={T.excerpt}
        value={post.excerpt}
        multiline
        help={T.excerptHelp}
        onCommit={(text) => commit("excerpt", { excerpt: text })}
        onDone={done(T.excerpt)}
      />
      <MediaField
        label={T.cover}
        name={T.cover}
        accepts="image"
        required={false}
        currentId={post.cover}
        env={media}
        onPick={(mediaId, add) => {
          const result = updatePost(spec, id, { cover: mediaId }, add);
          if (result.ok) onSpec(result.spec);
        }}
        onClear={() => {
          const result = updatePost(spec, id, { cover: null });
          if (result.ok) onSpec(result.spec);
        }}
        announce={announce}
        problems={[]}
        errorId={`${errorPrefix}-cover-error`}
      />
      <CommitField
        label={T.body}
        value={post.body}
        multiline
        rows={12}
        help={T.bodyHelp}
        same={(text, value) => text === value}
        onCommit={(text) => commit("body", { body: text })}
        onDone={done(T.body)}
      />
      <MediaField
        label={T.picture}
        name={T.picture}
        accepts="image"
        required={false}
        currentId={undefined}
        env={media}
        onPick={(mediaId, add) => {
          const body = post.body.trimEnd();
          const line = `![](${BODY_MEDIA_SCHEME}${mediaId})`;
          const result = updatePost(
            spec,
            id,
            { body: body === "" ? line : `${body}\n\n${line}` },
            add,
          );
          if (!result.ok) return;
          onSpec(result.spec);
          const item = result.spec.mediaLibrary.find((m) => m.id === mediaId);
          pictureSaid.current = T.pictureAdded(item ? itemName(item) : mediaId);
        }}
        onClear={() => undefined}
        // The picker announces after `onPick`: say where the picture went instead.
        announce={(message) => {
          announce(pictureSaid.current ?? message);
          pictureSaid.current = null;
        }}
        problems={[]}
        errorId={`${errorPrefix}-picture-error`}
      />
      <p className={styles.help}>{T.pictureHelp}</p>
      <div className={styles.field}>
        <label htmlFor={statusId} className={styles.label}>
          {T.status}
        </label>
        <select
          id={statusId}
          className={styles.select}
          value={post.status}
          onChange={(event) => {
            const status = event.target.value as BlogPost["status"];
            const result = updatePost(spec, id, { status });
            if (result.ok) {
              onSpec(result.spec);
              announce(
                status === "published"
                  ? T.published(post.title)
                  : T.drafted(post.title),
              );
            } else if (result.reason === "invalid") {
              // Publishing can give the post a page at a taken address.
              announce(Object.values(result.problems)[0] ?? UI.form.required);
            }
          }}
        >
          <option value="draft">{T.statusWord.draft}</option>
          <option value="published">{T.statusWord.published}</option>
        </select>
      </div>
      {canRemove ? (
        <button
          type="button"
          className={styles.add}
          onClick={() => {
            const result = removePost(spec, id);
            if (!result.ok) return;
            onSpec(result.spec);
            announce(T.removed(post.title));
            onRemoved();
          }}
        >
          {T.remove}
        </button>
      ) : (
        <p className={styles.help}>{T.noRemove}</p>
      )}
      <button type="button" className={styles.add} onClick={onClose}>
        {T.closePost}
      </button>
    </fieldset>
  );
}

/** Categories and posts per page (P8.5a). Settings, not content: removing an unused category is not a delete. */
function BlogSettings({
  spec,
  onSpec,
  announce,
}: {
  spec: SiteSpec;
  onSpec: (spec: SiteSpec, key?: string) => void;
  announce: (message: string) => void;
}) {
  const newId = useId();
  const [name, setName] = useState("");
  const { categories, postsPerPage } = spec.blog.settings;

  const add = () => {
    const text = name.trim();
    const result = addCategory(spec, text);
    if (result.ok) {
      onSpec(result.spec);
      setName("");
      announce(T.categoryAdded(text));
    } else if (result.reason === "unchanged") {
      announce(T.categoryExists(text));
    }
  };

  return (
    <fieldset className={styles.group}>
      <legend className={styles.legend}>{T.settings}</legend>
      <CommitField
        label={T.perPage}
        type="number"
        value={String(postsPerPage)}
        onCommit={(text) => {
          const n = text.trim() === "" ? Number.NaN : Number(text);
          const result = setPostsPerPage(spec, n);
          if (result.ok) {
            onSpec(result.spec, "blog:postsPerPage");
            return null;
          }
          return result.reason === "unchanged" ? null : T.perPageProblem;
        }}
        onDone={() => announce(T.changed(T.perPage))}
      />
      <p className={styles.label}>{T.categories}</p>
      {categories.length === 0 ? (
        <p className={styles.empty}>{T.noCategoriesYet}</p>
      ) : (
        <ul className={styles.galleryItems} aria-label={T.categories}>
          {categories.map((category) => (
            <li key={category} className={styles.row}>
              <span>{category}</span>
              <button
                type="button"
                className={styles.move}
                aria-label={`${T.removeCategory}: ${category}`}
                onClick={() => {
                  const result = removeCategory(spec, category);
                  if (result.ok) {
                    onSpec(result.spec);
                    announce(T.categoryRemoved(category));
                  } else if (result.reason === "in-use") {
                    announce(T.categoryInUse(category));
                  }
                }}
              >
                {T.removeCategory}
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className={styles.field}>
        <label htmlFor={newId} className={styles.label}>
          {T.newCategory}
        </label>
        <input
          id={newId}
          className={styles.input}
          value={name}
          autoComplete="off"
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              add();
            }
          }}
        />
      </div>
      <button type="button" className={styles.add} onClick={add}>
        {T.addCategory}
      </button>
    </fieldset>
  );
}
