import { test } from "node:test";
import assert from "node:assert/strict";
import { buildRank, isWhole } from "./build-files.ts";

test("files that decide what runs are recognised, workflows first", () => {
  for (const path of [".github/workflows/ci.yml", ".github/actions/setup/index.js", "tools/x/action.yml", ".circleci/config.yml"]) assert.equal(buildRank(path), 0, path);
  for (const path of [
    "package.json", "apps/web/package.json", "Dockerfile", "docker/Dockerfile.dev", "api.dockerfile", "docker-compose.yml", "Makefile", "scripts/build.js", "packages/a/scripts/x.py",
    "install.sh", "build.gradle.kts", "gradlew", "gradle/wrapper/gradle-wrapper.jar", "pom.xml", "setup.py", "tests/conftest.py", "pyproject.toml", "requirements-dev.txt", "tox.ini",
    "crates/a/build.rs", "Cargo.toml", ".cargo/config.toml", "vite.config.ts", "jest.config.cjs", ".npmrc", ".yarnrc.yml", ".yarn/releases/yarn-4.cjs", ".husky/pre-commit", "Gemfile", "go.mod",
    "CMakeLists.txt", "src/App.csproj", "Directory.Build.props", ".gitmodules", ".pre-commit-config.yaml", "gulpfile.js", "BUILD.bazel",
  ]) assert.equal(buildRank(path), 1, path);
  for (const path of ["package-lock.json", "a/yarn.lock", "pnpm-lock.yaml", "go.sum", "Cargo.lock"]) assert.equal(buildRank(path), 2, path);
  for (const path of ["src/index.ts", "docs/github/workflows.md", "README.md", "src/builder.ts", "test/a.test.js", "src/binary.go", "styles/main.css"]) assert.equal(buildRank(path), null, path);
});

test("a patch that lacks lines is not whole", () => {
  const patch = "@@ -1,2 +1,2 @@\n a\n-b\n+c\n\\ No newline at end of file";
  assert.equal(isWhole({ patch, additions: 1, deletions: 1 }), true);
  assert.equal(isWhole({ patch, additions: 2, deletions: 1 }), false);
  assert.equal(isWhole({ additions: 0, deletions: 0 }), false);
});
