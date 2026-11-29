# @layertwo/cdk-constructs

Reusable [AWS CDK](https://aws.amazon.com/cdk/) constructs with secure defaults baked in, for TypeScript projects.

Published to [npm](https://www.npmjs.com/package/@layertwo/cdk-constructs) as a JSII library. Only the TypeScript/JS package is published.

## Installation

```bash
npm install @layertwo/cdk-constructs
```

## Constructs

| Export                        | Applies to                       | Defaults                                                                                                                      |
| ----------------------------- | -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `BucketDefaultsInjector`      | `s3.Bucket`                      | Blocks all public access, S3-managed encryption, SSL enforced, TLS 1.2 minimum, versioning on. Skips `encryption` when `encryptionKey` is set, and `blockPublicAccess` when a public `accessControl` is set. |
| `TableDefaultsInjector`       | `dynamodb.Table`                 | On-demand billing (`PAY_PER_REQUEST`), point-in-time recovery, deletion protection. Skipped when provisioned capacity is passed. |
| `LogGroupDefaultsInjector`    | `logs.LogGroup`                  | One month retention. Logs are never destroyed with the stack.                                                  |
| `KeyDefaultsInjector`         | `kms.Key`                        | Key rotation enabled for symmetric keys.                                                                                     |
| `DistributionDefaultsInjector` | `cloudfront.Distribution`        | TLS 1.2 (2021) floor when a certificate is set, `PRICE_CLASS_100`.                                              |
| `TopicDefaultsInjector`        | `sns.Topic`                      | SSL enforced.                                                                                                                 |
| `AutoScalingGroupDefaultsInjector` | `autoscaling.AutoScalingGroup` | IMDSv2 required.                                                                                                              |
| `FargateServiceDefaultsInjector` | `ecs.FargateService`           | Deployment circuit breaker with rollback.                                                                                     |
| `Ec2ServiceDefaultsInjector`   | `ecs.Ec2Service`                 | Deployment circuit breaker with rollback.                                                                                     |
| `FileSystemDefaultsInjector`   | `efs.FileSystem`                 | Encryption at rest.                                                                                                           |
| `GitHubOidcRole`          | `iam.Role`                       | Role assumable by GitHub Actions via OIDC, scoped to a repo and optionally a branch or environment.                           |
| `DnsValidatedCertificate` | `certificatemanager.Certificate` | Always DNS-validated against the supplied Route53 hosted zone.                                                                |
| `PythonFunction`          | `lambda.Function`                | Bundles a `uv` project in Docker, hashes the source tree (no re-upload when nothing changed), ARM64 + Python 3.15 by default. |
| `UvLayer`                 | `lambda.LayerVersion`            | Packages a `uv` project's dependencies under `/opt/python`, ARM64 + Python 3.15 by default.                                   |

`layertwoDefaults()` returns all ten injectors. They only fill props you leave unset, so passing your own value wins. `API.md` lists classes only; `layertwoDefaults()` is the TypeScript entry point. The other constructs enforce their listed behaviour even when you pass the same prop; all unlisted props pass straight through.

Upgrading from `SecureBucket` / `SecureTable`? They are removed. Use the plain `s3.Bucket` / `dynamodb.Table` L2s with `layertwoDefaults()`. The old classes forced their security props; the injectors only fill unset props, so explicit values now win. For a public website bucket, pass `publicReadAccess: true` together with `blockPublicAccess: BlockPublicAccess.BLOCK_ACLS`.

Two cases need care before you adopt this in an existing stack. Log groups without a retention keep two years by default; adopting this shortens them to 30 days and CloudWatch deletes older events, so set `retention` on groups you need to keep longer. Tables with provisioned secondary indexes (`addGlobalSecondaryIndex` with `readCapacity`/`writeCapacity`) need `billingMode: BillingMode.PROVISIONED`, because the default is on-demand. Existing unencrypted EFS file systems cannot be encrypted in place; they have to be replaced.

## Usage

```typescript
import * as path from "node:path";
import { App } from "aws-cdk-lib";
import {
  DnsValidatedCertificate,
  GitHubOidcRole,
  PythonFunction,
  UvLayer,
  layertwoDefaults,
} from "@layertwo/cdk-constructs";
import { AttributeType, Table } from "aws-cdk-lib/aws-dynamodb";
import { HostedZone } from "aws-cdk-lib/aws-route53";
import { BlockPublicAccess, Bucket } from "aws-cdk-lib/aws-s3";

// Register the baseline once for every stack in the app
const app = new App({ propertyInjectors: layertwoDefaults() });
// then create your stacks with `new MyStack(app, "MyStack")`

// Inside a stack: plain L2s pick up the defaults
const bucket = new Bucket(this, "Assets");

const table = new Table(this, "Sessions", {
  partitionKey: { name: "id", type: AttributeType.STRING },
});

// IAM role for a GitHub Actions workflow on main
const deployRole = new GitHubOidcRole(this, "DeployRole", {
  owner: "layertwo",
  repo: "my-app",
  branch: "main",
});

// ACM certificate validated via Route53
new DnsValidatedCertificate(this, "Cert", {
  domainName: "example.com",
  hostedZone: HostedZone.fromLookup(this, "Zone", {
    domainName: "example.com",
  }),
});

// Python Lambda from a uv project (built in Docker at synth time)
new PythonFunction(this, "Fetcher", {
  rootDir: path.join(__dirname, "../services/fetcher"),
  index: "src/entrypoint/__init__.py",
  handler: "handle_event",
  environment: { TABLE_NAME: table.tableName },
});
```

### Python bundling and caching

`PythonFunction` builds inside AWS's SAM build image for the Python version, so it needs Docker at synth time. The image ships `uv` and a C toolchain, and its glibc matches Lambda. The asset is fingerprinted from the project source — `uv.lock` changes rebuild it, caches and `.venv` do not.

Two things make that fast in CI:

```yaml
# Skip bundling entirely when the source hash matches a previous run.
- uses: actions/cache@v4
  with:
    path: cdk.out
    key: cdk-assets-${{ github.sha }}
    restore-keys: cdk-assets-

# Cache the image layers; type=gha needs BuildKit, and fails on a plain local daemon.
- uses: docker/setup-buildx-action@v3
```

```typescript
const cacheScope = "lambda-bundling";
new PythonFunction(this, "Fetcher", {
  rootDir,
  bundling: process.env.CI
    ? {
        cacheFrom: [{ type: "gha", params: { scope: cacheScope } }],
        cacheTo: { type: "gha", params: { mode: "max", scope: cacheScope } },
      }
    : {},
});
```

The default image is AWS's SAM build image for the selected Python version, so dependencies that need a C toolchain build normally. Pass `bundling.image` to use your own build image.

### Python layers

`UvLayer` packages a project's third-party dependencies into a layer at `/opt/python`. It uses the same bundling engine and defaults as `PythonFunction`; pass it through the function's `layers` prop. A layer is built for one runtime and architecture, so keep them aligned with the functions that use it.

`PythonFunction` still installs its own project's dependencies into the function package, so the layer only saves space when the function's project holds app code and no runtime dependencies. Put the dependencies in the layer's project, or share one layer across functions.

```typescript
const deps = new UvLayer(this, "Deps", {
  rootDir: path.join(__dirname, "../layers/deps"),
});

new PythonFunction(this, "Fetcher", {
  rootDir: path.join(__dirname, "../services/fetcher"),
  layers: [deps],
});
```

## Development

This project uses [Projen](https://projen.io/) for configuration and build management. Configuration lives in `.projenrc.ts`.

### Setup

```bash
yarn install
npx projen          # regenerate project files from .projenrc.ts
```

Node.js 22 or 24 (the versions jsii supports). Dependency upgrades arrive as Renovate PRs — there is no local upgrade task.

### Common commands

```bash
npm run build       # full build: compile (jsii) + test + package
npm run compile     # compile TypeScript only
npm test            # tests with coverage
npm run test:watch  # tests in watch mode
npm run eslint      # linter
npm run package     # generate distributable packages
npx projen          # re-synthesize generated files
```

### Making changes

1. Add the construct in `src/` and export it from `src/index.ts`.
2. Add a matching `test/<name>.test.ts` using CDK assertions.
3. Run `npm run build`.
4. For build/config changes, edit `.projenrc.ts` and run `npx projen`.

Do not edit files marked `~~ Generated by projen` — change `.projenrc.ts` and regenerate instead.

## Technology Stack

- **Language**: TypeScript 5.9
- **Framework**: AWS CDK 2.275.0
- **Testing**: Jest 30 with ts-jest and CDK assertions
- **Linting**: ESLint 9 + Prettier
- **Publishing**: JSII

## Contributing

Ensure `npm run build` passes before opening a PR. Commits on `mainline` follow conventional commits; the release workflow bumps the version and publishes.

## License

Apache-2.0

## Author

Lucas Messenger (1335960+layertwo@users.noreply.github.com)

## Repository

https://github.com/layertwo/cdk-constructs
