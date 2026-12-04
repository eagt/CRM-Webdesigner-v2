import { findImage } from "../context";
import { Frame } from "../shared/Frame";
import { headingId, paragraphs } from "../shared/text";
import { Visual } from "../shared/Visual";
import type { SectionProps, VariantMap } from "../types";

type Props = SectionProps<"team">;
type Member = Props["section"]["content"]["members"][number];

/** One person: photo (optional, with the spec's alt text), name as `h3`, role, bio. */
function Person({
  member,
  context,
}: {
  member: Member;
  context: Props["context"];
}) {
  const photo = findImage(context, member.photo);
  return (
    <li className="team__member">
      {photo ? (
        <Visual item={photo} context={context} className="team__photo" />
      ) : null}
      <div className="team__body section-stack">
        <div className="team__who">
          <h3 className="section-subheading">{member.name}</h3>
          <p className="section-text section-text--muted">{member.role}</p>
        </div>
        {member.bio
          ? paragraphs(member.bio).map((text, i) => (
              <p key={i} className="section-text">
                {text}
              </p>
            ))
          : null}
      </div>
    </li>
  );
}

function TeamView({ section, context }: Props, layout: "grid" | "list") {
  const c = section.content;
  return (
    <Frame section={section} className={`team team--${layout}`}>
      <div className="section-container team__inner">
        <div className="team__header section-stack">
          <h2 id={headingId(section.id)} className="section-heading">
            {c.heading}
          </h2>
          {c.intro ? (
            <p className="section-text section-text--lead section-text--muted">
              {c.intro}
            </p>
          ) : null}
        </div>
        <ul className="team__members" role="list">
          {c.members.map((member, i) => (
            <Person key={i} member={member} context={context} />
          ))}
        </ul>
      </div>
    </Frame>
  );
}

/** Grid: people side by side, the photo above the name. */
const TeamGrid = (props: Props) => TeamView(props, "grid");
/** List: one person per row, a small photo beside the text. */
const TeamList = (props: Props) => TeamView(props, "list");

export const teamVariants: VariantMap<"team"> = {
  grid: TeamGrid,
  list: TeamList,
};
