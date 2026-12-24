import { type ReactNode, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { Button } from "../Button";
import { useTheme } from "../theme";
import { Avatar, Card, Icon, type IconName, openLink, SectionTitle, text, TextButton } from "../ui";
import { Graph } from "./Graph";
import { type Contributions, many, mergedUrl, personUrl, type Profile, type ProfileRepo, type PullWork, repoUrl, shareText, short, streaksOf, withCommas } from "./profile";
import { ShareSheet } from "./ShareSheet";

/** Everything about one person. The page around it scrolls. `children` go right below who it is. */
export function ProfileView({ profile, onRetry, children }: { profile: Profile; onRetry: () => void; children?: ReactNode }) {
  const { login, contributions, pulls, pinned, recent } = profile;
  return (
    <>
      <Person profile={profile} />
      {children}
      <SectionTitle>The last year</SectionTitle>
      {contributions ? <Year contributions={contributions} /> : <Missing what="The contribution graph" onRetry={onRetry} />}
      <SectionTitle>Pull requests</SectionTitle>
      {pulls ? <Pulls profile={profile} pulls={pulls} reviews={contributions?.reviews} /> : <Missing what="The pull requests" onRetry={onRetry} />}
      {pinned.length > 0 && (
        <>
          <SectionTitle>{profile.pinnedByStars ? "Most starred" : "Pinned"}</SectionTitle>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.shelf} contentContainerStyle={styles.shelfContent}>
            {pinned.map((repo) => (
              <PinnedRepo key={`${repo.owner}/${repo.repo}`} repo={repo} login={login} />
            ))}
          </ScrollView>
        </>
      )}
      {recent.length > 0 && (
        <>
          <SectionTitle>Recently active</SectionTitle>
          <Card style={styles.list}>
            {recent.map((repo, i) => (
              <RecentRepo key={repo.repo} repo={repo} first={i === 0} />
            ))}
          </Card>
        </>
      )}
    </>
  );
}

/** One part that GitHub didn't answer. The others show all the same. */
export function Missing({ what, onRetry }: { what: string; onRetry: () => void }) {
  const theme = useTheme();
  return (
    <Card>
      <Text style={[text.small, { color: theme.muted }]}>{what} could not be loaded.</Text>
      <TextButton icon="sync" label="Try again" onPress={onRetry} />
    </Card>
  );
}

// ---- Who

function Person({ profile }: { profile: Profile }) {
  const theme = useTheme();
  const [sharing, setSharing] = useState(false);
  const { login, name, bio, company, location, website, since, isYou, organizations = [] } = profile;
  const counts: [string, number | undefined, string][] = [
    ["Followers", profile.followers, "followers"],
    ["Following", profile.following, "following"],
    ["Repositories", profile.repositories, "repositories"],
    ["Starred", profile.starred, "stars"],
  ];
  return (
    <Card style={styles.person}>
      <View style={styles.who}>
        <View style={[styles.ring, { backgroundImage: `linear-gradient(135deg, ${theme.graph[2]}, ${theme.graph[1]} 60%, ${theme.accentSoft})` }]}>
          <View style={[styles.gap, { backgroundColor: theme.card }]}>
            <Avatar login={login} size={76} />
          </View>
        </View>
        <View style={styles.grow}>
          <Text accessibilityRole="header" style={[text.title, { color: theme.text }]}>
            {name ?? login}
          </Text>
          <Text selectable style={[text.body, { color: theme.muted }]}>
            @{login}
          </Text>
        </View>
      </View>
      {bio && (
        <Text selectable style={[text.body, { color: theme.text }]}>
          {bio}
        </Text>
      )}
      <View style={styles.facts}>
        {company && <Fact icon="organization">{company}</Fact>}
        {location && <Fact icon="location">{location}</Fact>}
        {since && <Fact icon="calendar">{`On GitHub since ${since.slice(0, 4)}`}</Fact>}
        {website?.startsWith("https://") ? (
          <TextButton link icon="link" label={withoutScheme(website)} onPress={() => openLink(website)} />
        ) : (
          website && <Fact icon="link">{withoutScheme(website)}</Fact>
        )}
      </View>
      <View style={styles.tiles}>
        {counts.map(
          ([label, count, tab]) =>
            count !== undefined && (
              <Pressable
                key={tab}
                accessibilityRole="link"
                accessibilityLabel={`${withCommas(count)} ${label.toLowerCase()}`}
                accessibilityHint="Opens GitHub"
                onPress={() => openLink(personUrl(login, tab))}
                style={({ pressed }) => [styles.tile, { opacity: pressed ? 0.5 : 1 }]}
              >
                <Figure label={label}>{short(count)}</Figure>
              </Pressable>
            ),
        )}
      </View>
      {organizations.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityLabel="Organizations" style={styles.organizations} contentContainerStyle={styles.organizationsContent}>
          {organizations.map((organization) => (
            <Pressable
              key={organization}
              accessibilityRole="link"
              accessibilityLabel={`Organization ${organization}`}
              onPress={() => openLink(personUrl(organization))}
              style={({ pressed }) => [styles.organization, { backgroundColor: theme.raised, opacity: pressed ? 0.5 : 1 }]}
            >
              <Avatar login={organization} size={24} />
              <Text style={[styles.organizationName, { color: theme.text }]}>{organization}</Text>
            </Pressable>
          ))}
        </ScrollView>
      )}
      <View style={styles.row}>
        {isYou && <Button fill icon="share-android" label="Share" onPress={() => setSharing(true)} />}
        <Button fill kind="quiet" icon="mark-github" label={isYou ? "GitHub" : "Open or follow on GitHub"} onPress={() => openLink(personUrl(login))} />
      </View>
      {sharing && <ShareSheet title="Share your profile" message={shareText(profile)} onClose={() => setSharing(false)} />}
    </Card>
  );
}

const withoutScheme = (url: string): string => url.replace(/^https?:\/\/(?:www\.)?/, "").replace(/\/$/, "");

function Fact({ icon, children }: { icon: IconName; children: string }) {
  const theme = useTheme();
  return (
    <View style={styles.fact}>
      <Icon name={icon} color={theme.muted} />
      <Text style={[styles.factText, { color: theme.muted }]}>{children}</Text>
    </View>
  );
}

/** A number and, in small letters, what it counts. */
function Figure({ label, children }: { label: string; children: string }) {
  const theme = useTheme();
  return (
    <>
      <Text numberOfLines={1} style={[styles.number, { color: theme.text }]}>
        {children}
      </Text>
      <Text numberOfLines={1} style={[styles.label, { color: theme.muted }]}>
        {label}
      </Text>
    </>
  );
}

function Tiles({ tiles }: { tiles: [label: string, number: string, spoken?: string][] }) {
  const theme = useTheme();
  return (
    <View style={styles.tiles}>
      {tiles.map(([label, number, spoken]) => (
        <View key={label} accessible accessibilityLabel={spoken ?? `${label}: ${number}`} style={[styles.tile, styles.box, { backgroundColor: theme.background }]}>
          <Figure label={label}>{number}</Figure>
        </View>
      ))}
    </View>
  );
}

// ---- What they did

function Year({ contributions }: { contributions: Contributions }) {
  const theme = useTheme();
  const { counts, total, hasPrivate } = contributions;
  const { current, longest, active } = streaksOf(counts);
  const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;
  return (
    <Card>
      <View accessible style={styles.total}>
        <Text style={[styles.hero, { color: theme.text }]}>{withCommas(total)}</Text>
        <Text style={[text.small, { color: theme.muted }]}>public {total === 1 ? "contribution" : "contributions"}</Text>
      </View>
      <Graph contributions={contributions} />
      <Tiles tiles={[["Current streak", days(current)], ["Longest streak", days(longest)], ["Active", days(active)]]} />
      {hasPrivate && <Text style={[text.small, { color: theme.muted }]}>The squares and streaks also count private work. GitHub gives only a number for it, never where it was.</Text>}
    </Card>
  );
}

/** More than this waits behind a button. */
const FIRST = 5;

function Pulls({ profile, pulls, reviews }: { profile: Profile; pulls: PullWork; reviews?: number }) {
  const theme = useTheme();
  const [all, setAll] = useState(false);
  const { opened, merged, elsewhere, projects, projectCount, counted } = pulls;
  const shown = all ? projects : projects.slice(0, FIRST);
  const most = Math.max(...projects.map((p) => p.merged));
  const tiles: [string, string, string?][] = [["Opened", short(opened), many(opened, "pull request") + " opened"], ["Merged", short(merged), many(merged, "pull request") + " merged"]];
  if (reviews !== undefined) tiles.push(["Reviews", short(reviews), many(reviews, "review") + " given"]);
  const notes = [
    all && projectCount > projects.length && `And ${many(projectCount - projects.length, "more project")}.`,
    counted < elsewhere && `Counted from the newest ${withCommas(counted)} of ${withCommas(elsewhere)}.`,
  ].filter((note) => typeof note === "string");
  return (
    <Card>
      <Tiles tiles={tiles} />
      <View style={styles.heading}>
        <Icon name="git-merge" size={18} color={theme.accent} />
        <Text accessibilityRole="header" style={[text.strong, styles.grow, { color: theme.text }]}>
          Merged by projects of others
        </Text>
        {elsewhere > 0 && <Text style={[text.strong, { color: theme.muted }]}>{withCommas(elsewhere)}</Text>}
      </View>
      {elsewhere === 0 && (
        <Text style={[text.small, { color: theme.muted }]}>{profile.isYou ? "None in the last year yet. When another project merges your pull request, it shows here." : "None in the last year."}</Text>
      )}
      {shown.map((project) => (
        <Pressable
          key={`${project.owner}/${project.repo}`}
          accessibilityRole="link"
          accessibilityLabel={`${project.owner}/${project.repo}, ${many(project.merged, "pull request")} merged, ${many(project.stars, "star")}`}
          accessibilityHint="Opens them on GitHub"
          onPress={() => openLink(mergedUrl(project, profile.login))}
          style={({ pressed }) => [styles.project, { opacity: pressed ? 0.5 : 1 }]}
        >
          <Avatar login={project.owner} size={34} />
          <View style={styles.grow}>
            <View style={styles.row}>
              <Text numberOfLines={1} style={[text.strong, styles.grow, { color: theme.text }]}>
                <Text style={[styles.owner, { color: theme.muted }]}>{project.owner}/</Text>
                {project.repo}
              </Text>
              <Stars count={project.stars} />
              <Text style={[text.strong, styles.merged, { color: theme.text }]}>{withCommas(project.merged)}</Text>
            </View>
            <View style={[styles.bar, { backgroundColor: theme.raised }]}>
              <View style={[styles.fill, { width: `${Math.max(3, (project.merged / most) * 100)}%`, backgroundColor: theme.graph[3] }]} />
            </View>
          </View>
        </Pressable>
      ))}
      {!all && projects.length > FIRST && <TextButton label={`Show all ${many(projectCount, "project")}`} icon="chevron-down" onPress={() => setAll(true)} />}
      {notes.length > 0 && <Text style={[text.small, { color: theme.muted }]}>{notes.join(" ")}</Text>}
    </Card>
  );
}

// ---- Where

function Stars({ count }: { count: number }) {
  const theme = useTheme();
  if (count === 0) return null;
  return (
    <View style={styles.stars}>
      <Icon name="star" size={13} color={theme.muted} />
      <Text style={[styles.meta, { color: theme.muted }]}>{short(count)}</Text>
    </View>
  );
}

function RepoFacts({ repo, children }: { repo: ProfileRepo; children?: ReactNode }) {
  const theme = useTheme();
  return (
    <View style={styles.repoFacts}>
      {repo.language && (
        <View style={styles.stars}>
          <View style={[styles.dot, { backgroundColor: repo.color ? `#${repo.color}` : theme.muted }]} />
          <Text style={[styles.meta, { color: theme.muted }]}>{repo.language}</Text>
        </View>
      )}
      <Stars count={repo.stars} />
      {repo.forks > 0 && (
        <View style={styles.stars}>
          <Icon name="repo-forked" size={13} color={theme.muted} />
          <Text style={[styles.meta, { color: theme.muted }]}>{short(repo.forks)}</Text>
        </View>
      )}
      {children}
    </View>
  );
}

const spokenRepo = ({ repo, description, language, stars, isFork }: ProfileRepo): string =>
  [repo, isFork && "a fork", description, language, stars > 0 && many(stars, "star")].filter(Boolean).join(", ");

function PinnedRepo({ repo, login }: { repo: ProfileRepo; login: string }) {
  const theme = useTheme();
  const theirs = repo.owner.toLowerCase() === login.toLowerCase();
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={spokenRepo(repo)}
      accessibilityHint="Opens GitHub"
      onPress={() => openLink(repoUrl(repo))}
      style={({ pressed }) => [styles.pinned, { backgroundColor: pressed ? theme.raised : theme.card, borderColor: theme.border }]}
    >
      <View style={styles.row}>
        <Icon name="repo" color={theme.accent} />
        <Text numberOfLines={1} style={[text.strong, styles.grow, { color: theme.text }]}>
          {!theirs && <Text style={[styles.owner, { color: theme.muted }]}>{repo.owner}/</Text>}
          {repo.repo}
        </Text>
      </View>
      <Text numberOfLines={3} style={[text.small, styles.description, { color: theme.muted }]}>
        {repo.description ?? "No description."}
      </Text>
      <RepoFacts repo={repo} />
    </Pressable>
  );
}

function RecentRepo({ repo, first }: { repo: ProfileRepo; first: boolean }) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={spokenRepo(repo)}
      accessibilityHint="Opens GitHub"
      onPress={() => openLink(repoUrl(repo))}
      style={({ pressed }) => [styles.recent, !first && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: theme.border }, { opacity: pressed ? 0.5 : 1 }]}
    >
      <View style={styles.row}>
        <Icon name={repo.isFork ? "repo-forked" : "repo"} color={theme.muted} />
        <Text numberOfLines={1} style={[text.strong, styles.grow, { color: theme.text }]}>
          {repo.repo}
        </Text>
        <Icon name="chevron-right" color={theme.muted} />
      </View>
      {repo.description && (
        <Text numberOfLines={2} style={[text.small, { color: theme.muted }]}>
          {repo.description}
        </Text>
      )}
      <RepoFacts repo={repo}>{repo.isFork && <Text style={[styles.meta, { color: theme.muted }]}>Fork</Text>}</RepoFacts>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  person: { gap: 14 },
  who: { flexDirection: "row", alignItems: "center", gap: 14 },
  ring: { borderRadius: 999, padding: 3 },
  gap: { borderRadius: 999, padding: 3 },
  grow: { flex: 1 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  facts: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 16, rowGap: 6 },
  fact: { flexDirection: "row", alignItems: "center", gap: 6, maxWidth: "100%" },
  factText: { flexShrink: 1, fontSize: 15, lineHeight: 21 },
  tiles: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  tile: { flexGrow: 1, flexBasis: 68, minHeight: 48, alignItems: "center", justifyContent: "center" },
  box: { flexBasis: 90, borderRadius: 18, paddingVertical: 12, paddingHorizontal: 6 },
  number: { fontSize: 19, lineHeight: 24, fontWeight: "800", letterSpacing: -0.3, fontVariant: ["tabular-nums"] },
  label: { fontSize: 12, lineHeight: 16 },
  organizations: { marginHorizontal: -18, flexGrow: 0 },
  organizationsContent: { paddingHorizontal: 18, gap: 8 },
  organization: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44, borderRadius: 999, paddingLeft: 10, paddingRight: 14 },
  organizationName: { fontSize: 14, fontWeight: "600" },
  total: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", columnGap: 8 },
  hero: { fontSize: 34, lineHeight: 41, fontWeight: "800", letterSpacing: -0.8 },
  heading: { flexDirection: "row", alignItems: "center", gap: 8, paddingTop: 4 },
  project: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 48 },
  owner: { fontWeight: "400" },
  merged: { minWidth: 26, textAlign: "right", fontVariant: ["tabular-nums"] },
  bar: { height: 5, borderRadius: 3, marginTop: 5, overflow: "hidden" },
  fill: { height: 5, borderRadius: 3 },
  stars: { flexDirection: "row", alignItems: "center", gap: 4 },
  meta: { fontSize: 13, lineHeight: 18 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  shelf: { marginHorizontal: -14, flexGrow: 0 },
  shelfContent: { paddingHorizontal: 14, gap: 10 },
  pinned: { width: 264, borderWidth: StyleSheet.hairlineWidth, borderRadius: 24, padding: 16, gap: 8 },
  description: { flexGrow: 1, minHeight: 38 },
  repoFacts: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 14, rowGap: 4 },
  list: { paddingVertical: 4, gap: 0 },
  recent: { paddingVertical: 14, gap: 6 },
});
