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
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldLabel,
  FieldLegend,
  FieldSet,
  FieldTitle,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { EditorSelect, SelectField } from "./EditorControls";
import {
  ACTION,
  FIELD,
  GROUP,
  HELP,
  LABEL,
  LEGEND,
  LIST,
  ROW_BUTTON,
  ROW_META,
} from "./editor-ui";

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
      <p className={HELP}>{T.help}</p>
      {posts.length === 0 ? (
        <p className={HELP}>{T.empty}</p>
      ) : (
        <ol className={LIST} aria-label={T.listLabel}>
          {posts.map((post) => (
            <li key={post.id}>
              <Button
                type="button"
                variant="outline"
                className={ROW_BUTTON}
                aria-current={post.id === openId ? "true" : undefined}
                onClick={() => setOpenId(post.id)}
              >
                <span className="font-bold [overflow-wrap:anywhere]">
                  {post.title}
                </span>
                <span data-meta className={ROW_META}>
                  {T.rowDetails(T.statusWord[post.status], post.date)}
                </span>
              </Button>
            </li>
          ))}
        </ol>
      )}
      <Button
        type="button"
        ref={newRef}
        variant="outline"
        className={ACTION}
        onClick={add}
      >
        {T.newPost}
      </Button>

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
    <FieldSet className={GROUP}>
      <FieldLegend className={LEGEND}>{T.postGroup(post.title)}</FieldLegend>
      <p className={HELP}>{T.inPreview}</p>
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
      <Field className={FIELD}>
        <FieldLabel htmlFor={categoryId} className={LABEL}>
          {T.category}
        </FieldLabel>
        <EditorSelect
          id={categoryId}
          value={post.category ?? ""}
          options={[
            { value: "", label: T.noCategory },
            ...categories.map((name) => ({ value: name, label: name })),
          ]}
          describedBy={
            categories.length === 0 ? `${categoryId}-help` : undefined
          }
          onChange={(value) => {
            const problem = commit("category", {
              category: value === "" ? null : value,
            });
            announce(problem ?? T.changed(T.category));
          }}
        />
        {categories.length === 0 ? (
          <p id={`${categoryId}-help`} className={HELP}>
            {T.noCategories}
          </p>
        ) : null}
      </Field>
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
      <p className={HELP}>{T.pictureHelp}</p>
      <SelectField
        label={T.status}
        value={post.status}
        options={[
          { value: "draft", label: T.statusWord.draft },
          { value: "published", label: T.statusWord.published },
        ]}
        onChange={(value) => {
          const status = value as BlogPost["status"];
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
      />
      {canRemove ? (
        <Button
          type="button"
          variant="outline"
          className={ACTION}
          onClick={() => {
            const result = removePost(spec, id);
            if (!result.ok) return;
            onSpec(result.spec);
            announce(T.removed(post.title));
            onRemoved();
          }}
        >
          {T.remove}
        </Button>
      ) : (
        <p className={HELP}>{T.noRemove}</p>
      )}
      <Button
        type="button"
        variant="outline"
        className={ACTION}
        onClick={onClose}
      >
        {T.closePost}
      </Button>
    </FieldSet>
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
    <FieldSet className={GROUP}>
      <FieldLegend className={LEGEND}>{T.settings}</FieldLegend>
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
      <FieldTitle className={LABEL}>{T.categories}</FieldTitle>
      {categories.length === 0 ? (
        <p className={HELP}>{T.noCategoriesYet}</p>
      ) : (
        <ul className={cn(LIST, "gap-3")} aria-label={T.categories}>
          {categories.map((category) => (
            <li key={category} className="grid justify-items-start gap-1">
              <span className="[overflow-wrap:anywhere]">{category}</span>
              <Button
                type="button"
                variant="outline"
                className={ACTION}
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
              </Button>
            </li>
          ))}
        </ul>
      )}
      <Field className={FIELD}>
        <FieldLabel htmlFor={newId} className={LABEL}>
          {T.newCategory}
        </FieldLabel>
        <Input
          id={newId}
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
      </Field>
      <Button type="button" variant="outline" className={ACTION} onClick={add}>
        {T.addCategory}
      </Button>
    </FieldSet>
  );
}
