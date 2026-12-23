// Which files decide what runs when a project's checks start.

/** Workflows and the actions they use. */
const isAutomation = (path: string): boolean => /^\.(github|circleci|buildkite|gitlab)\//.test(path) || /(^|\/)action\.ya?ml$/.test(path) || path === ".gitlab-ci.yml";

const LOCKS = /^(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|deno\.lock|cargo\.lock|poetry\.lock|uv\.lock|pdm\.lock|pipfile\.lock|gemfile\.lock|composer\.lock|go\.sum|flake\.lock|packages\.lock\.json|gradle\.lockfile|podfile\.lock|pubspec\.lock|mix\.lock|package\.resolved)$/;

/** Files that install something, or name what to run. */
const BUILD = [
  /^(package|deno|bunfig|lerna|nx|turbo|project|composer|global|app)\.(jsonc?|toml)$/,
  /^pnpm-workspace\.yaml$/, /^\.(npmrc|yarnrc(\.yml)?|pnpmfile\.cjs|gitmodules|gitattributes|pre-commit-config\.yaml|envrc|tool-versions|bazelrc|babelrc|mocharc|eslintrc|swcrc)/,
  /\.config\.[cm]?[jt]s$/, /^(gulpfile|gruntfile|jakefile|webpack|rollup|setup|conftest|noxfile|fabfile|tasks|manage|build)\b.*\.([cm]?[jt]s|py|rs|sbt|zig|xml)$/,
  /^(pyproject\.toml|setup\.cfg|tox\.ini|pytest\.ini|pipfile|requirements.*\.(txt|in)|constraints.*\.txt|environment.*\.ya?ml)$/,
  /^(cargo\.toml|rust-toolchain(\.toml)?|go\.(mod|work)|gemfile|rakefile|podfile|fastfile|package\.swift|pubspec\.yaml|mix\.exs)$/, /\.(gemspec|podspec|nix)$/,
  /^(pom\.xml|mvnw(\.cmd)?|gradlew(\.bat)?|gradle\.properties|gradle-wrapper\.(properties|jar))$/, /\.gradle(\.kts)?$/, /\.(cs|fs|vb|vcx)proj$/, /\.(sln|props|targets)$/, /^nuget\.config$/,
  /^((gnu)?makefile|configure(\.ac)?|cmakelists\.txt|meson\.build|justfile|taskfile\.ya?ml|mise\.toml|earthfile|procfile|vagrantfile|jenkinsfile)/, /\.(mk|cmake|am|bzl|bazel)$/, /^(workspace|build)$/,
  /^(docker|container)file|\.dockerfile$|^(docker-)?compose.*\.ya?ml$|^\.dockerignore$/,
  /\.(sh|bash|zsh|ps1|psm1|bat|cmd)$/,
];
/** Folders whose files are there to be run. */
const TOOLS = /(^|\/)(scripts?|bin|ci|tools?|hack|build|\.husky|\.cargo|\.mvn|buildsrc|build-logic|\.yarn)\//;

/** 0 for workflows, 1 for other build files, 2 for lock files, null for the rest. */
export function buildRank(path: string): 0 | 1 | 2 | null {
  const lower = path.toLowerCase();
  const name = lower.slice(lower.lastIndexOf("/") + 1);
  if (isAutomation(lower)) return 0;
  if (LOCKS.test(name)) return 2;
  return TOOLS.test(lower) || BUILD.some((known) => known.test(name)) ? 1 : null;
}

/** Whether a patch has every line GitHub counted, so nothing in it was left out. */
export function isWhole({ patch, additions, deletions }: { patch?: string; additions: number; deletions: number }): boolean {
  if (patch === undefined) return false;
  const starting = (sign: string) => patch.split("\n").filter((line) => line.startsWith(sign)).length;
  return starting("+") === additions && starting("-") === deletions;
}
