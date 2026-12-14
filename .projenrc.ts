import { awscdk, github, javascript } from "projen";
const project = new awscdk.AwsCdkConstructLibrary({
  author: "Lucas Messenger",
  authorAddress: "1335960+layertwo@users.noreply.github.com",
  cdkVersion: "2.278.0",
  defaultReleaseBranch: "mainline",
  jsiiVersion: "~6.0.0",
  typescriptVersion: "^6.0.3",
  name: "layertwo-cdk-constructs",
  projenrcTs: true,
  repositoryUrl: "https://github.com/layertwo/cdk-constructs",
  renovatebot: true,
  mergify: false,
  vscode: true,
  prettier: true,
  mutableBuild: true,
  depsUpgrade: false,
  packageName: "@layertwo/cdk-constructs",
  npmAccess: javascript.NpmAccess.PUBLIC,
  npmRegistryUrl: "https://registry.npmjs.org",
  npmTrustedPublishing: true,
});

// Local design and plan notes stay out of the repo.
project.addGitIgnore("/docs/");

// Type-check compatibility with cdk-monitoring-constructs without shipping it.
project.addDevDeps("cdk-monitoring-constructs@^11.0.0");

const bundling = project.github?.addWorkflow("bundling");
bundling?.on({ pullRequest: {}, workflowDispatch: {} });
bundling?.addJob("bundling", {
  runsOn: ["${{ matrix.runner }}"],
  permissions: { contents: github.workflows.JobPermission.READ },
  strategy: {
    failFast: false,
    matrix: {
      include: [
        { runner: "ubuntu-latest", arch: "x86_64", runtime: "3.12" },
        { runner: "ubuntu-latest", arch: "x86_64", runtime: "3.15" },
        { runner: "ubuntu-26.04-arm", arch: "arm64", runtime: "3.12" },
        { runner: "ubuntu-26.04-arm", arch: "arm64", runtime: "3.15" },
      ],
    },
  },
  steps: [
    { uses: "actions/checkout@v7" },
    {
      uses: "actions/setup-node@v7",
      with: { "node-version": "lts/*", "package-manager-cache": false },
    },
    { run: "yarn install --check-files" },
    {
      name: "bundling tests",
      run: "npx jest test/lambda-bundling.test.ts",
      env: {
        TEST_ARCH: "${{ matrix.arch }}",
        TEST_RUNTIME: "${{ matrix.runtime }}",
      },
    },
  ],
});

project.addGitIgnore(".DS_Store");

project.synth();
